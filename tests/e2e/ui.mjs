// Recorre la interfaz y guarda capturas. Uso: npm run build && node tests/e2e/ui.mjs <carpeta-con-e2e>
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
const app = await _electron.launch({
  args: ['.'],
  env: { ...process.env, HEXCUT_USER_DATA: join(out, 'userdata-ui'), HEXCUT_PORT: '0' }
})
const errors = []
try {
  const page = await app.firstWindow()
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.waitForSelector('.topbar')
  const size = async (w, h) => {
    await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h])
    await page.waitForTimeout(500)
  }
  const shot = async (name) => {
    await page.waitForTimeout(450)
    await page.screenshot({ path: join(out, `ui-${name}.png`) })
  }
  const overflow = () =>
    page.evaluate(() => ({
      window: [innerWidth, innerHeight],
      app: document.querySelector('.app').scrollWidth,
      preview: document.querySelector('.preview').getBoundingClientRect().width,
      right: document.querySelector('.panel.right').getBoundingClientRect().right
    }))

  await size(1100, 680)
  await shot('vacio')
  // Abre el proyecto generado por smoke.mjs, por la misma vía que la IA.
  await app.evaluate(({ BrowserWindow }, path) => {
    BrowserWindow.getAllWindows()[0].webContents.send('agent:request', 9999, 'open', { path }, 'ui')
  }, join(out, 'proyecto.hexcut'))
  await page.waitForTimeout(2500)
  console.log('1100px', await overflow())
  await shot('proyecto-1100')
  await size(1440, 860)
  console.log('1440px', await overflow())

  await page.locator('.tl-clip.kind-video').last().click({ position: { x: 60, y: 14 } })
  await shot('propiedades')
  await page.locator('.panel-tabs').getByText('Transiciones').click()
  await page.getByText('Hexágono', { exact: false }).first().hover()
  await shot('transiciones')
  await page.getByText('Asistente IA').click()
  await shot('chat')
  await page.keyboard.press('Control+k')
  await shot('buscador')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+e')
  await shot('exportar')
  await page.keyboard.press('Escape')

  // ¿Cuánto tarda en arrancar la reproducción?
  await page.keyboard.press('Home')
  await page.mouse.click(700, 120)
  const read = () => page.locator('.transport .time').first().textContent()
  await page.keyboard.press('Space')
  const samples = []
  const start = Date.now()
  while (Date.now() - start < 3000) {
    samples.push(`${Date.now() - start}ms=${await read()}`)
    await page.waitForTimeout(250)
  }
  await page.keyboard.press('Space')
  console.log('reproducción:', samples.join('  '))
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 15) : 'ninguno')
  await app.close()
}
