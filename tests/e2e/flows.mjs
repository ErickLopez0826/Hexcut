// Usa la interfaz con el ratón como una persona: menú de proyectos, catálogo, lo aplicado a un clip,
// menús, pistas, recorte, paneles redimensionables y persistencia al reabrir la app.
// Uso: node tests/e2e/flows.mjs <carpeta>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])
ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=300:d=4', '-shortest', '-pix_fmt', 'yuv420p', file('uno.mp4'))
ffmpeg('-f', 'lavfi', '-i', 'mandelbrot=s=1280x720:r=30', '-t', '4', '-pix_fmt', 'yuv420p', file('dos.mp4'))

const errors = []
let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}

let app, page, client
async function launch() {
  rmSync(file('userdata/mcp.json'), { force: true })
  app = await _electron.launch({
    ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
    env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' }
  })
  page = await app.firstWindow()
  page.on('console', (m) => (m.type() === 'error' || /program not valid/.test(m.text())) && errors.push(m.text().slice(0, 300)))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  // El tamaño de la ventana lo decide el gestor de ventanas; se fija el de la vista.
  await page.setViewportSize({ width: 1600, height: 900 })
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  client = new Client({ name: 'flujos', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
}

const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args })
  const text = result.content.find((c) => c.type === 'text')?.text ?? ''
  if (result.isError) throw new Error(`${name}: ${text}`)
  return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
}
const state = () => call('get_state', { detail: true })
const clips = async () => (await state()).tracks.flatMap((t) => t.clips)
const clipById = async (id) => (await clips()).find((c) => c.id === id)
const shot = (name) => page.screenshot({ path: file(`${name}.png`) })
const settle = () => page.waitForTimeout(350)
const box = async (selector) => page.locator(selector).first().boundingBox()

async function drag(selector, dx, dy) {
  const b = await box(selector)
  const x = b.x + b.width / 2
  const y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 })
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
  await settle()
}

try {
  await launch()
  await page.getByText('Todavía no tienes proyectos').waitFor()
  await shot('01-inicio-vacio')
  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  await settle()
  check('crear un proyecto abre el editor', (await page.locator('.home-layer').count()) === 0)

  const [a, b] = await call('media_import', { paths: [file('uno.mp4'), file('dos.mp4')] })
  const first = (await call('clip_add', { assetId: a.assetId, start: 0 })).clipId
  const second = (await call('clip_add', { assetId: b.assetId, start: 4 })).clipId
  await call('seek', { time: 4.4 })
  await page.waitForTimeout(800)
  await shot('02-editor')

  const clipEl = (index) => page.locator('.tl-clip').nth(index)
  const selectClip = async (id) => {
    const name = id === first ? 'uno' : 'dos'
    await page.locator('.tl-clip', { hasText: name }).first().click({ position: { x: 40, y: 30 } })
    await settle()
  }
  await selectClip(second)

  const tab = async (name) => {
    await page.locator('.library [role=tab]', { hasText: name }).click()
    await page.waitForTimeout(900)
  }
  await tab('Transiciones')
  await shot('03-transiciones')
  await page.locator('.library [title^="Aplicar transición"]').nth(3).click()
  await settle()
  check('un clic en una transición la aplica', Boolean((await clipById(second)).transition), JSON.stringify((await clipById(second)).transition))

  await tab('Filtros')
  await page.locator('.library [title^="Aplicar filtro"]').nth(5).click()
  await settle()
  check('un clic en un filtro lo aplica', (await clipById(second)).filter !== 'none', (await clipById(second)).filter)
  await shot('04-filtros')

  await tab('Efectos')
  await page.locator('.library [title^="Aplicar efecto"], .library .lib-card').nth(2).click()
  await settle()
  check('un clic en un efecto lo añade', (await clipById(second)).effects.length === 1, JSON.stringify((await clipById(second)).effects))
  await shot('05-efectos')

  const chips = await page.locator('.tl-chip').allInnerTexts()
  check('el clip muestra lo que lleva encima', chips.length === 3, chips.join(' | ').replace(/\n/g, ''))
  check('el panel lista lo aplicado', (await page.locator('.applied-row').count()) === 3)

  await page.getByRole('button', { name: /^Quitar Filtro:/ }).first().click()
  await settle()
  check('se puede desactivar el filtro', (await clipById(second)).filter === 'none')

  await tab('Texto')
  await page.locator('.library .text-card').nth(1).click()
  await settle()
  check('un clic en un estilo añade texto', (await clips()).some((c) => c.kind === 'text'))
  await shot('06-texto')

  // Menú contextual del clip.
  await tab('Medios')
  await clipEl(0).click({ button: 'right', position: { x: 30, y: 10 } })
  await settle()
  await shot('07-menu-clip')
  const before = (await clips()).length
  await page.getByRole('menuitem', { name: /Duplicar/ }).click()
  await settle()
  check('el menú del clip duplica', (await clips()).length === before + 1)
  await page.keyboard.press('Control+z')
  await settle()

  await selectClip(first)
  await page.keyboard.press('Control+c')
  await call('seek', { time: 9 })
  await page.keyboard.press('Control+v')
  await settle()
  check('copiar y pegar con el teclado', (await clips()).length === before + 1)
  await page.keyboard.press('Control+z')
  await settle()

  // Quitar una pista.
  const tracksBefore = (await state()).tracks.length
  await page.locator('.tl-track-header.video, .tl-track-header').last().click({ button: 'right' })
  await settle()
  await shot('08-menu-pista')
  await page.getByRole('menuitem', { name: /Quitar pista/ }).click()
  await settle()
  check('se puede quitar una pista', (await state()).tracks.length === tracksBefore - 1)
  await page.keyboard.press('Control+z')
  await settle()
  check('y recuperarla con Ctrl+Z', (await state()).tracks.length === tracksBefore)

  // Recorte.
  await selectClip(first)
  await page.getByRole('button', { name: 'Recortar imagen' }).first().click()
  await page.locator('.crop-box').waitFor()
  await page.getByRole('radio', { name: '1:1' }).click()
  await settle()
  await shot('09-recorte')
  await page.getByRole('button', { name: 'Aplicar' }).click()
  await settle()
  const crop = (await clipById(first)).crop
  check('recortar a 1:1', Math.abs(crop.left + crop.right - 0.4375) < 0.01, JSON.stringify(crop))
  await page.waitForTimeout(500)
  await shot('10-recortado')

  // Paneles redimensionables.
  const size = async () => ({
    left: (await box('.library')).width,
    right: (await box('.panel.right')).width,
    timeline: (await box('section.tl')).height
  })
  const s0 = await size()
  await drag('.splitter-left', 120, 0)
  await drag('.splitter-right', -100, 0)
  await drag('.splitter-timeline', 0, -90)
  const s1 = await size()
  check('biblioteca más ancha', s1.left > s0.left + 80, `${s0.left} → ${s1.left}`)
  check('panel derecho más ancho', s1.right > s0.right + 60, `${s0.right} → ${s1.right}`)
  check('línea de tiempo más alta', s1.timeline > s0.timeline + 50, `${s0.timeline} → ${s1.timeline}`)
  await shot('11-paneles-grandes')

  // Menú de proyectos.
  await call('seek', { time: 1 })
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Mis proyectos' }).click()
  await page.locator('.home-card').first().waitFor()
  await page.waitForTimeout(600)
  await shot('12-inicio')
  check('el proyecto aparece con miniatura', (await page.locator('.home-card img').count()) === 1)
  await page.keyboard.press('Delete')
  check('en el menú los atajos del editor no actúan', (await clips()).length === before)
  check('que una IA lea el proyecto no saca del menú', (await page.locator('.home-layer').count()) === 1)

  await page.getByRole('button', { name: /^Renombrar/ }).click()
  await page.getByLabel('Nuevo nombre del proyecto').fill('Mi viaje')
  await page.keyboard.press('Enter')
  await settle()
  await page.locator('.home-card-actions [title=Duplicar]').click()
  await page.waitForTimeout(600)
  check('renombrar y duplicar proyectos', (await page.locator('.home-card').count()) === 2, (await page.locator('.home-card-name').allInnerTexts()).join(', '))

  // Cerrar la app y volver a abrirla.
  await client.close()
  await app.close()
  await launch()
  await page.locator('.home-card').first().waitFor()
  check('los proyectos siguen ahí al reabrir', (await page.locator('.home-card').count()) === 2)
  await page.locator('.home-card', { hasText: 'Mi viaje' }).last().click()
  await page.waitForTimeout(1200)
  check('al abrirlo están sus clips', (await clips()).length === before, `${(await clips()).length} de ${before}`)
  check('los paneles conservan su tamaño', Math.abs((await size()).left - s1.left) < 3)
  await shot('13-reabierto')

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.waitForTimeout(700)
  await shot('14-ventana-pequena')
  const preview = await box('.stage')
  check('en ventana pequeña la vista previa sigue usable', preview.width > 320 && preview.height > 150, `${Math.round(preview.width)}×${Math.round(preview.height)}`)
  await client.close()
} catch (error) {
  failures++
  console.log('FALLO:', error.message.slice(0, 900))
  await page?.screenshot({ path: file('fallo.png') }).catch(() => {})
} finally {
  console.log('errores de consola:', errors.length ? [...new Set(errors)].slice(0, 6) : 'ninguno')
  console.log(`fallos: ${failures}`)
  if (failures || errors.length) process.exitCode = 1
  await app?.close().catch(() => {})
}
