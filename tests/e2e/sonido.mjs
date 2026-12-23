// El reloj del video y el volumen general, medido en el archivo exportado.
// Uso: npm run build && node tests/e2e/sonido.mjs <carpeta>
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
// 75 s para pasar del minuto; el tono, a un nivel intermedio para que quepa subirlo.
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=75', '-f', 'lavfi', '-i', 'sine=f=440:d=75', '-af', 'volume=2', '-shortest', '-pix_fmt', 'yuv420p', file('tono.mp4')])

const app = await _electron.launch({
  ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
  env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' }
})
const errors = []
let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}

try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.setViewportSize({ width: 1100, height: 680 })
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args })
    const text = result.content.find((c) => c.type === 'text')?.text ?? ''
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const settle = () => page.waitForTimeout(400)

  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  const [{ assetId }] = await call('media_import', { paths: [file('tono.mp4')] })
  await call('clip_add', { assetId })

  // ---- Reloj ----
  const clock = () => page.locator('.transport .time').first().innerText()
  const seconds = (text) => text.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  check('la duración se lee en minutos y segundos', (await page.locator('.transport .time').last().innerText()) === '01:15.0')
  await call('seek', { time: 30 })
  await settle()
  check('30 segundos no son un minuto', (await clock()) === '00:30.0', await clock())
  await call('seek', { time: 58 })
  await settle()
  await page.keyboard.press('Space')
  const started = Date.now()
  await page.waitForTimeout(4000)
  await page.keyboard.press('Space')
  const real = (Date.now() - started) / 1000
  const shown = seconds(await clock()) - 58
  check('al reproducir avanza como un reloj y pasa de 00:59 a 01:00', Math.abs(shown - real) < 0.5 && (await clock()).startsWith('01:0'), `${shown.toFixed(1)} s en ${real.toFixed(1)} s · ${await clock()}`)

  // ---- Volumen general ----
  const slider = page.getByRole('slider', { name: 'Volumen general' })
  const level = async (name) => {
    await call('export_video', { path: file(name), overwrite: true })
    const report = spawnSync('ffmpeg', ['-i', file(name), '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
    return { mean: Number(/mean_volume: (-?[\d.]+)/.exec(report)[1]), max: Number(/max_volume: (-?[\d.]+)/.exec(report)[1]) }
  }
  const original = await level('cien.m4a')
  const box = await slider.boundingBox()
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2)
  await settle()
  const half = Number(await slider.inputValue())
  check('la barra baja el volumen', half > 40 && half < 60, `${half} %`)
  await slider.fill('50')
  const low = await level('cincuenta.m4a')
  check('al 50 % suena a la mitad (unos 10 dB menos)', Math.abs(original.mean - low.mean - 10) < 1.5, `${original.mean} → ${low.mean} dB`)
  await slider.fill('200')
  const high = await level('doble.m4a')
  check('al 200 % suena más fuerte sin pasarse del máximo', high.mean - original.mean > 5 && high.max <= 0.5, `${original.mean} → ${high.mean} dB, pico ${high.max}`)
  await slider.fill('0')
  const none = await level('cero.m4a')
  check('al 0 % no se oye', none.max < -60, `${none.max} dB`)
  await page.screenshot({ path: file('volumen.png') })
  await slider.dblclick()
  await settle()
  check('doble clic vuelve a 100 %', (await slider.inputValue()) === '100', await slider.inputValue())

  await slider.fill('70')
  await settle()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await settle()
  check('se puede deshacer', (await slider.inputValue()) === '100', await slider.inputValue())
  await slider.fill('130')
  await page.screenshot({ path: file('reloj.png') })
  check('sin errores en la consola', !errors.length, errors.join(' | '))
  await client.close()
} catch (error) {
  check('la prueba llega al final', false, error.message)
} finally {
  await app.close()
  console.log(`fallos: ${failures}`)
  process.exit(failures ? 1 : 0)
}
