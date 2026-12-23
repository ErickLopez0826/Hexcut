// Interacciones reales con ratón y teclado sobre la línea de tiempo.
// Uso: npm run build && node tests/e2e/mouse.mjs <carpeta-con-e2e>
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
const app = await _electron.launch({
  args: ['.'],
  env: { ...process.env, HEXCUT_USER_DATA: join(out, 'userdata-mouse'), HEXCUT_PORT: '0' }
})
const errors = []
let failures = 0
const check = (name, ok, extra = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${name} ${extra}`)
}
try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.waitForSelector('.topbar')
  await app.evaluate(({ BrowserWindow }, path) => {
    BrowserWindow.getAllWindows()[0].webContents.send('agent:request', 9999, 'open', { path }, 'ui')
  }, join(out, 'proyecto.hexcut'))
  await page.waitForSelector('.tl-clip')
  await page.waitForTimeout(800)

  const clips = () =>
    page.$$eval('.tl-clip', (els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect()
        return { name: e.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height, cls: e.className }
      })
    )
  const images = async () => (await clips()).filter((c) => c.cls.includes('kind-image'))
  const drag = async (x1, y1, x2, y2) => {
    await page.mouse.move(x1, y1)
    await page.mouse.down()
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 4 })
    await page.mouse.move(x2, y2, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(500)
  }
  const undo = async () => {
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(500)
  }

  let [img] = await images()
  const original = { x: img.x, y: img.y, w: img.w }

  await drag(img.x + img.w / 2, img.y + img.h / 2, img.x + img.w / 2 + 90, img.y + img.h / 2)
  ;[img] = await images()
  check('arrastrar mueve el clip', Math.abs(img.x - original.x - 90) < 10, `(${Math.round(img.x - original.x)} px)`)
  await undo()
  ;[img] = await images()
  check('deshacer lo devuelve', Math.abs(img.x - original.x) < 1)

  await drag(img.x + img.w - 3, img.y + img.h / 2, img.x + img.w - 63, img.y + img.h / 2)
  ;[img] = await images()
  check('recortar por la derecha', Math.abs(original.w - img.w - 60) < 10, `(${Math.round(original.w - img.w)} px)`)
  await undo()

  ;[img] = await images()
  await drag(img.x + 3, img.y + img.h / 2, img.x + 63, img.y + img.h / 2)
  ;[img] = await images()
  check('recortar por la izquierda', Math.abs(img.x - original.x - 60) < 10 && Math.abs(original.w - img.w - 60) < 10)
  await undo()

  const before = (await clips()).length
  ;[img] = await images()
  await drag(img.x + img.w / 2, img.y + img.h / 2, img.x + img.w / 2, img.y - 70)
  ;[img] = await images()
  check('arrastrar a la pista superior', img.y < original.y - 20 && (await clips()).length === before)
  await undo()

  const ruler = await page.locator('.tl-ruler').boundingBox()
  ;[img] = await images()
  await page.mouse.click(img.x + img.w / 2, ruler.y + ruler.height / 2)
  await page.mouse.click(img.x + 30, img.y + img.h / 2)
  await page.mouse.click(img.x + img.w / 2, ruler.y + ruler.height / 2)
  await page.keyboard.press('s')
  await page.waitForTimeout(500)
  check('S corta el clip seleccionado', (await images()).length === 2 && (await clips()).length === before + 1)
  await page.keyboard.press('Delete')
  await page.waitForTimeout(500)
  check('Supr borra la selección', (await clips()).length === before)
  await undo()
  await undo()
  check('dos deshacer restauran todo', (await images()).length === 1 && (await clips()).length === before)

  // Arrastrar un recurso de la biblioteca a la línea de tiempo.
  const card = page.locator('.library [draggable="true"]').first()
  await card.dragTo(page.locator('.tl-ruler'), { targetPosition: { x: 760, y: 90 }, force: true })
  await page.waitForTimeout(700)
  check('arrastrar desde la biblioteca añade un clip', (await clips()).length === before + 1)
  await undo()

  await page.locator('.tl-clip.kind-video').last().click({ position: { x: 60, y: 14 } })
  const slider = page.getByRole('slider').nth(0)
  const box = await slider.boundingBox()
  await drag(box.x + box.width * 0.5, box.y + box.height / 2, box.x + box.width * 0.8, box.y + box.height / 2)
  const value = Number(await slider.inputValue())
  await undo()
  check('un arrastre de control es un solo deshacer', value !== 0 && Number(await slider.inputValue()) === 0, `(${value})`)

  await page.screenshot({ path: join(out, 'mouse.png') })

  // Edición directa sobre la vista previa: mover la imagen y escalarla.
  const ruler2 = await page.locator('.tl-ruler').boundingBox()
  ;[img] = await images()
  await page.mouse.click(img.x + img.w / 2, ruler2.y + ruler2.height / 2)
  await page.waitForTimeout(600)
  const canvas = await page.locator('.stage canvas').boundingBox()
  const center = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }
  await page.mouse.click(center.x, center.y)
  await page.waitForTimeout(400)
  const gizmo = () => page.locator('.gizmo-box').boundingBox()
  const first = await gizmo()
  check('clic en la vista previa selecciona', Boolean(first))
  await drag(center.x, center.y, center.x + 80, center.y + 30)
  const moved = await gizmo()
  check('arrastrar en la vista previa mueve', Math.abs(moved.x - first.x - 80) < 4, `(${Math.round(moved.x - first.x)} px)`)
  await drag(moved.x, moved.y, moved.x + 60, moved.y + 45)
  const scaled = await gizmo()
  check('la esquina cambia el tamaño', scaled.width < moved.width - 40, `(${Math.round(moved.width)} → ${Math.round(scaled.width)})`)
  await page.screenshot({ path: join(out, 'gizmo.png') })
  await undo()
  await undo()
  check('dos deshacer devuelven posición y tamaño', Math.abs((await gizmo()).x - first.x) < 2)

  // Ayuda animada.
  await page.getByRole('button', { name: /Quitar silencios/ }).hover({ force: true })
  await page.waitForTimeout(1300)
  await page.screenshot({ path: join(out, 'ayuda.png') })
  check('la ayuda animada es visible', await page.locator('.tip:hover .tip-box').isVisible())

  // Autoguardado: al reiniciar la ventana, el proyecto está en el menú con todo su trabajo.
  const count = (await clips()).length
  await page.keyboard.press('Control+a')
  await page.waitForTimeout(1500)
  await page.reload()
  await page.locator('.home-card').first().click()
  await page.waitForSelector('.tl-clip', { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(800)
  check('el autoguardado recupera el proyecto', (await clips()).length === count, `(${(await clips()).length}/${count})`)
} catch (error) {
  failures++
  console.log('FALLO:', error.message.split('\n').slice(0, 6).join('\n'))
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 8) : 'ninguno')
  await app.close()
}
process.exit(failures ? 1 : 0)
