// Volumen, exportación, fps, pantalla completa, filtros, barra de la línea de tiempo y conexión de la IA.
// Uso: npm run build && node tests/e2e/studio.mjs <carpeta> [--sin-red]
// El último apartado simula un equipo sin FFmpeg, Claude ni Gemini y descarga FFmpeg (120 MB).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
const offline = process.argv.includes('--sin-red')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])
const probe = (path) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path]).toString())
ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-af', 'volume=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('escena.mp4'))

const errors = []
let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}

async function launch(profile, env = {}) {
  const app = await _electron.launch({
    ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
    env: { ...process.env, HEXCUT_USER_DATA: file(profile), HEXCUT_PORT: '0', ...env }
  })
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.setViewportSize({ width: 1440, height: 900 })
  return { app, page }
}

async function importVideo(app, page) {
  await app.evaluate(({ dialog }, path) => (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })), file('escena.mp4'))
  await page.getByRole('button', { name: 'Importar' }).click()
  await page.locator('.asset-card').first().waitFor({ timeout: 20_000 })
}

// ==================== equipo del autor ====================
let { app, page } = await launch('userdata')
try {
  const wait = (ms) => page.waitForTimeout(ms)
  const shot = (name) => page.screenshot({ path: file(`${name}.png`) })
  await page.evaluate(() => {
    window.__levels = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      let sum = 0
      const data = this.buffer.getChannelData(0)
      for (const v of data) sum += v * v
      window.__levels.push(Math.sqrt(sum / data.length))
      return start.apply(this, args)
    }
  })
  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  await importVideo(app, page)

  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 })
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const state = () => call('get_state', { detail: true })
  const asset = (await state()).assets[0]
  await call('clip_add', { assetId: asset.id })
  const clipId = (await state()).tracks.flatMap((t) => t.clips)[0].id

  // ---------- volumen ----------
  const level = async (volume) => {
    await call('clip_update', { clipIds: [clipId], volume })
    await page.evaluate(() => (window.__levels = []))
    await call('seek', { time: 0 })
    await page.locator('.play').click()
    await wait(1400)
    await page.locator('.play').click()
    const levels = await page.evaluate(() => window.__levels)
    return 20 * Math.log10(levels[2])
  }
  const full = await level(1)
  const half = await level(0.5)
  const hundredth = await level(0.01)
  check('al 50 % se oye la mitad de fuerte (unos 10 dB menos)', Math.abs(full - half - 10) < 0.5, `${(full - half).toFixed(1)} dB`)
  check('al 1 % casi no se oye', full - hundredth > 60, `${(full - hundredth).toFixed(1)} dB menos`)
  await call('clip_update', { clipIds: [clipId], volume: 1 })

  // ---------- la vista previa respeta los fps ----------
  const distinctFrames = async (fps) => {
    await call('project_settings', { fps })
    await call('seek', { time: 0.5 })
    await page.locator('.play').click()
    await wait(300)
    const count = await page.evaluate(
      () =>
        new Promise((done) => {
          const source = document.querySelector('.stage canvas')
          const copy = new OffscreenCanvas(160, 90)
          const context = copy.getContext('2d', { willReadFrequently: true })
          const seen = []
          const start = performance.now()
          const tick = () => {
            context.drawImage(source, 0, 0, 160, 90)
            const data = context.getImageData(0, 0, 160, 90).data
            let hash = 0
            for (let i = 0; i < data.length; i += 4) hash = (hash * 31 + data[i] + data[i + 1] * 3) | 0
            if (seen.at(-1) !== hash) seen.push(hash)
            if (performance.now() - start < 2000) requestAnimationFrame(tick)
            else done(seen.length / 2)
          }
          requestAnimationFrame(tick)
        })
    )
    await page.locator('.play').click()
    return count
  }
  const at10 = await distinctFrames(10)
  const at30 = await distinctFrames(30)
  check('a 10 fps la vista previa va a saltos', at10 > 6 && at10 < 13, `${at10} imágenes por segundo`)
  check('a 30 fps va fluida', at30 > 22, `${at30} imágenes por segundo`)

  // ---------- formatos de salida ----------
  const formats = { mp4: ['h264', 'aac'], mov: ['h264', 'aac'], webm: ['vp9', 'opus'], gif: ['gif'], mp3: ['mp3'], m4a: ['aac'], wav: ['pcm_s16le'] }
  for (const [extension, codecs] of Object.entries(formats)) {
    const path = file(`salida.${extension}`)
    try {
      await call('export_video', { path, resolution: extension === 'gif' ? 240 : 360, ...(extension === 'gif' ? { fps: 10 } : {}) })
      const info = probe(path)
      const found = info.streams.map((s) => s.codec_name)
      check(`exporta ${extension.toUpperCase()}`, codecs.every((c) => found.includes(c)) && found.length === codecs.length && Math.abs(Number(info.format.duration) - 6) < 0.3, `${found.join('+')}, ${Number(info.format.duration).toFixed(1)} s, ${Math.round(statSync(path).size / 1024)} KB`)
    } catch (error) {
      check(`exporta ${extension.toUpperCase()}`, false, error.message.slice(0, 200))
    }
  }
  await call('export_video', { path: file('fps24.mp4'), fps: 24, resolution: 360 })
  check('los fps pedidos quedan en el archivo', probe(file('fps24.mp4')).streams[0].avg_frame_rate === '24/1')
  check('no quedan archivos intermedios', !['mp3', 'gif'].some((e) => existsSync(file(`salida.${e}.parcial`)) || existsSync(file(`salida.${e}.convertido`))))

  // ---------- barra horizontal y pantalla completa ----------
  const bar = await page.locator('.tl-scroll').evaluate((e) => e.offsetHeight - e.clientHeight)
  check('la barra horizontal de la línea de tiempo es grande', bar >= 18, `${bar} px`)
  const canvasWidth = () => page.evaluate(() => document.querySelector('.stage canvas').getBoundingClientRect().width)
  const normal = await canvasWidth()
  await page.getByRole('button', { name: 'Pantalla completa', exact: true }).click()
  await wait(700)
  check('pasa a pantalla completa', await page.evaluate(() => Boolean(document.fullscreenElement)))
  check('el video se ve más grande', (await canvasWidth()) > normal * 1.3, `${Math.round(normal)} → ${Math.round(await canvasWidth())} px`)
  check('tiene barra de posición', await page.getByRole('slider', { name: 'Posición del video' }).isVisible())
  await shot('pantalla-completa')
  await page.getByRole('button', { name: 'Salir de pantalla completa' }).click()
  await wait(500)
  await page.keyboard.press('f')
  await wait(500)
  check('la tecla F también la abre', await page.evaluate(() => Boolean(document.fullscreenElement)))
  await page.keyboard.press('f')
  await wait(500)
  check('y la cierra', await page.evaluate(() => !document.fullscreenElement))

  // ---------- filtros de la biblioteca ----------
  for (const tab of ['Transiciones', 'Filtros', 'Efectos', 'Sonidos']) {
    await page.locator('.library').getByText(tab, { exact: true }).first().click()
    await wait(500)
    const selects = await page.locator('.library').getByRole('combobox').or(page.locator('.library [aria-haspopup="listbox"]')).count()
    check(`${tab}: un solo desplegable de categoría, sin píldoras`, selects >= 1 && (await page.locator('.lib-chip').count()) === 0)
    await shot(`filtros-${tab}`)
  }

  // ---------- un solo formato vertical ----------
  await page.locator('.topbar').getByRole('button', { name: /YouTube/ }).or(page.locator('.topbar [aria-haspopup="listbox"]')).first().click()
  const options = await page.getByRole('option').allTextContents()
  check('Reels y TikTok son una sola opción', options.filter((o) => /9:16/.test(o)).length === 1, options.join(' | ').slice(0, 160))
  await page.keyboard.press('Escape')

  // ---------- conectar la IA ----------
  await page.getByRole('button', { name: 'Asistente IA' }).click()
  await page.getByRole('button', { name: 'Usar esta cuenta' }).waitFor({ timeout: 40_000 })
  check('en un perfil nuevo pide conectar antes de usar el chat', !(await page.locator('.chat-input').isVisible()))
  await page.getByRole('button', { name: 'Usar esta cuenta' }).click()
  await page.locator('.chat-input').waitFor({ timeout: 40_000 })
  check('al aceptar la sesión aparece el chat', true)
  await page.getByRole('button', { name: 'Cuenta de IA' }).click()
  await page.getByRole('button', { name: 'Dejar de usar en Hexcut' }).click()
  await page.getByRole('button', { name: 'Usar esta cuenta' }).waitFor({ timeout: 40_000 })
  check('se puede dejar de usar', true)
} catch (error) {
  failures++
  console.log('FALLO inesperado:', error.message)
  await page.screenshot({ path: file('fallo.png') }).catch(() => {})
} finally {
  await app.close().catch(() => {})
}

// ==================== equipo sin nada (el de otra persona) ====================
const home = file('casa-ajena')
mkdirSync(join(home, 'AppData', 'Local'), { recursive: true })
const windows = process.env.SystemRoot ?? 'C:\\Windows'
const clean = Object.fromEntries(Object.keys(process.env).filter((k) => k.toUpperCase() === 'PATH').map((k) => [k, `${windows}\\System32;${windows}`]))
;({ app, page } = await launch('userdata-ajeno', { ...clean, USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData', 'Local') }))
try {
  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  await page.getByText('Falta FFmpeg', { exact: false }).waitFor({ timeout: 20_000 })
  check('sin FFmpeg, avisa y ofrece descargarlo', true)
  await page.getByRole('button', { name: 'Asistente IA' }).click()
  await page.getByRole('button', { name: 'Instalar Claude Code' }).waitFor({ timeout: 40_000 })
  check('sin Claude instalado, ofrece instalarlo', !(await page.locator('.chat-input').isVisible()))
  await page.screenshot({ path: file('ajeno-claude.png') })
  await page.getByRole('tab', { name: 'Gemini' }).click()
  await page.getByRole('button', { name: 'Instalar Antigravity CLI' }).waitFor({ timeout: 40_000 })
  check('y lo mismo con Gemini', true)
  await page.setViewportSize({ width: 1100, height: 680 })
  await page.screenshot({ path: file('ajeno-1100.png') })
  if (!offline) {
    await page.getByRole('button', { name: /Descargar \(120 MB\)/ }).click()
    await page.getByText('Falta FFmpeg', { exact: false }).waitFor({ state: 'hidden', timeout: 600_000 })
    check('descarga FFmpeg', existsSync(file('userdata-ajeno/ffmpeg/ffmpeg.exe')) && !existsSync(file('userdata-ajeno/ffmpeg/descarga')))
    await importVideo(app, page)
    check('y con él ya importa videos', (await page.locator('.asset-card').count()) === 1)
  }
} catch (error) {
  failures++
  console.log('FALLO inesperado:', error.message)
  await page.screenshot({ path: file('fallo-ajeno.png') }).catch(() => {})
} finally {
  await app.close().catch(() => {})
}

console.log(`errores de consola: ${errors.length ? errors.join('\n') : 'ninguno'}`)
console.log(`fallos: ${failures}`)
process.exit(failures ? 1 : 0)
