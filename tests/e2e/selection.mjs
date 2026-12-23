// Selección con recuadro y edición de varios clips a la vez, con el ratón y el teclado.
// Uso: node tests/e2e/selection.mjs <carpeta>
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
ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'sine=f=300:d=3', '-shortest', '-pix_fmt', 'yuv420p', file('v.mp4'))
ffmpeg('-f', 'lavfi', '-i', 'sine=f=500:d=3', file('s.wav'))

const errors = []
let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}

const app = await _electron.launch({
  ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
  env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' }
})
try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'seleccion', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args })
    const text = result.content.find((c) => c.type === 'text')?.text ?? ''
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const state = () => call('get_state', { detail: true })
  const clips = async () => (await state()).tracks.flatMap((t) => t.clips)
  const selected = async () => (await state()).selection
  const starts = async () => (await clips()).map((c) => c.start).sort((a, b) => a - b).join(' ')
  const settle = () => page.waitForTimeout(400)

  const [v, s] = await call('media_import', { paths: [file('v.mp4'), file('s.wav')] })
  await call('clip_add', { assetId: v.assetId, start: 0 })
  await call('clip_add', { assetId: v.assetId, start: 4 })
  await call('clip_add', { assetId: s.assetId, start: 1 })
  await call('clip_addText', { content: 'Título', start: 2, duration: 2 })
  await page.waitForSelector('.tl-clip')
  await settle()

  const bounds = async () => {
    const boxes = await Promise.all((await page.locator('.tl-clip').all()).map((el) => el.boundingBox()))
    return {
      left: Math.min(...boxes.map((b) => b.x)),
      right: Math.max(...boxes.map((b) => b.x + b.width)),
      top: Math.min(...boxes.map((b) => b.y)),
      bottom: Math.max(...boxes.map((b) => b.y + b.height))
    }
  }
  async function drag(from, to, { hold } = {}) {
    if (hold) await page.keyboard.down(hold)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 })
    await page.mouse.move(to.x, to.y, { steps: 5 })
    await page.screenshot({ path: file('arrastrando.png') })
    await page.mouse.up()
    if (hold) await page.keyboard.up(hold)
    await settle()
  }
  const boxAll = async (options) => {
    const b = await bounds()
    await drag({ x: b.right + 80, y: b.bottom + 70 }, { x: b.left + 4, y: b.top + 4 }, options)
  }

  await boxAll()
  check('el recuadro selecciona todo lo que toca', (await selected()).length === 4, `${(await selected()).length} de 4`)
  check('se indica cuántos hay seleccionados', (await page.locator('.tl-count').innerText()) === '4 clips seleccionados')
  await page.screenshot({ path: file('seleccionados.png') })

  // Arrastrar uno mueve a todos.
  const before = await starts()
  const one = await page.locator('.tl-clip', { hasText: 'v.mp4' }).first().boundingBox()
  await drag({ x: one.x + 60, y: one.y + 30 }, { x: one.x + 180, y: one.y + 30 })
  const moved = (await starts()).split(' ').map(Number)
  const deltas = moved.map((t, i) => +(t - Number(before.split(' ')[i])).toFixed(2))
  check('arrastrar uno mueve a todo el grupo', deltas[0] > 0.5 && new Set(deltas).size === 1, `desplazamiento ${deltas.join(' / ')} s`)
  check('y siguen seleccionados', (await selected()).length === 4)
  await page.keyboard.press('Control+z')
  await settle()
  check('un solo Ctrl+Z los devuelve', (await starts()) === before)

  // Filtro a todos los que se ven, desde la biblioteca.
  await page.locator('.library [role=tab]', { hasText: 'Filtros' }).click()
  await settle()
  await page.locator('.library [title^="Aplicar filtro"]').nth(4).click()
  await settle()
  const list = await clips()
  check('un filtro se aplica a todos los visibles', list.filter((c) => c.kind !== 'audio').every((c) => c.filter !== 'none'))
  check('y no toca el audio', list.filter((c) => c.kind === 'audio').every((c) => c.filter === 'none'))

  await page.locator('.library [role=tab]', { hasText: 'Efectos' }).click()
  await settle()
  await page.locator('.library .lib-card').nth(0).click()
  await settle()
  check('un efecto se añade a todos', (await clips()).filter((c) => c.kind !== 'audio').every((c) => c.effects.length === 1))

  await page.keyboard.press('Control+d')
  await settle()
  check('Ctrl+D duplica el grupo entero', (await clips()).length === 8 && (await selected()).length === 4, `${(await clips()).length} clips`)
  await page.keyboard.press('Control+z')
  await settle()

  await boxAll()
  await page.keyboard.press('Control+c')
  await call('seek', { time: 7 })
  await page.keyboard.press('Control+v')
  await settle()
  const pasted = (await clips()).filter((c) => c.start >= 6.9).map((c) => +c.start.toFixed(2)).sort((a, b) => a - b)
  check('copiar y pegar conserva las distancias', pasted.join(' ') === '7 8 9 11', pasted.join(' '))
  await page.keyboard.press('Control+z')
  await settle()

  await boxAll()
  await page.keyboard.press('Delete')
  await settle()
  check('Supr borra todo lo seleccionado', (await clips()).length === 0)
  await page.keyboard.press('Control+z')
  await settle()
  check('y Ctrl+Z lo recupera', (await clips()).length === 4)

  // Un clic en un hueco suelta la selección y mueve el cabezal.
  await boxAll()
  const b = await bounds()
  await page.mouse.click(b.right + 120, b.bottom + 70)
  await settle()
  check('un clic en un hueco suelta la selección', (await selected()).length === 0)
  check('y lleva el cabezal allí', (await state()).cursor > 6.9)

  // Con Ctrl el recuadro suma a lo que ya había.
  await page.locator('.tl-clip', { hasText: 's.wav' }).click({ position: { x: 30, y: 10 } })
  const video = await page.locator('.tl-clip', { hasText: 'v.mp4' }).first().boundingBox()
  await drag({ x: b.right + 80, y: video.y + 10 }, { x: video.x + 10, y: video.y + 30 }, { hold: 'Control' })
  check('con Ctrl se añade a la selección', (await selected()).length === 3, `${(await selected()).length}`)

  // La regla sigue sirviendo para moverse por el tiempo.
  const ruler = await page.locator('.tl-ruler').boundingBox()
  await drag({ x: ruler.x + 300, y: ruler.y + 10 }, { x: ruler.x + 420, y: ruler.y + 10 })
  check('arrastrar en la regla mueve el cabezal y no selecciona', (await selected()).length === 3)
  await client.close()
} catch (error) {
  failures++
  console.log('FALLO:', error.message.slice(0, 700))
  await (await app.firstWindow()).screenshot({ path: file('fallo.png') }).catch(() => {})
} finally {
  console.log('errores de consola:', errors.length ? [...new Set(errors)].slice(0, 6) : 'ninguno')
  console.log(`fallos: ${failures}`)
  if (failures || errors.length) process.exitCode = 1
  await app.close()
}
