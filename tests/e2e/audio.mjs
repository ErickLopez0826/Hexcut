// Separar voces (por pistas y con IA), arrastrar transiciones entre clips y los controles propios, en la app real.
// Uso: npm run build && node tests/e2e/audio.mjs <carpeta>
// La primera vez descarga el separador de voz (o usa HEXCUT_SEPARATE_DIR).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])

writeFileSync(
  file('voz.ps1'),
  `\ufeffAdd-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$es = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'es-*' } | Select-Object -First 1
if ($es) { $s.SelectVoice($es.VoiceInfo.Name) }
$s.SetOutputToWaveFile('${file('voz.wav')}')
$s.Speak('Oye, ten cuidado que viene por la izquierda. Me queda muy poca vida, necesito que me cures.')
$s.Dispose()
`,
  'utf16le'
)
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file('voz.ps1')])
const voice = '[V]aresample=48000,aformat=channel_layouts=stereo,apad=whole_dur=12'
const music = 'aevalsrc=0.12*sin(2*PI*220*t)+0.1*sin(2*PI*277*t)+0.08*sin(2*PI*330*t):s=48000:d=12'
const noise = 'anoisesrc=color=white:amplitude=0.12:r=48000:d=12'
// Una sola pista con todo mezclado: la tiene que separar la red neuronal.
ffmpeg(
  '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=12', '-i', file('voz.wav'), '-f', 'lavfi', '-i', music, '-f', 'lavfi', '-i', noise,
  '-filter_complex', `${voice.replace('[V]', '[1:a]')}[v];[v][2:a][3:a]amix=inputs=3:normalize=0[a]`,
  '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-t', '12', file('mezcla.mp4')
)
// Como una grabación de Discord: mezcla, juego y voz en pistas aparte.
ffmpeg(
  '-f', 'lavfi', '-i', 'smptebars=size=1280x720:rate=30:duration=12', '-i', file('voz.wav'), '-f', 'lavfi', '-i', music,
  '-filter_complex', `${voice.replace('[V]', '[1:a]')},asplit[v1][v2];[2:a]aformat=channel_layouts=stereo,asplit[j1][j2];[v1][j1]amix=inputs=2:normalize=0[m]`,
  '-map', '0:v', '-map', '[m]', '-map', '[j2]', '-map', '[v2]',
  '-metadata:s:a:0', 'handler_name=0:all', '-metadata:s:a:1', 'handler_name=0:application', '-metadata:s:a:2', 'handler_name=123:voice',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-t', '12', file('discord.mp4')
)

/** Cuánto se parece `path` a la voz limpia (SI-SDR en dB). */
function likeness(path) {
  const load = (input) => {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', input, '-ar', '16000', '-ac', '1', '-t', '8', '-f', 'f32le', '-'], { maxBuffer: 1 << 26 })
    return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
  }
  const ref = load(file('voz.wav'))
  const got = load(path)
  const n = Math.min(ref.length, got.length)
  let dot = 0
  let power = 0
  for (let i = 0; i < n; i++) [dot, power] = [dot + got[i] * ref[i], power + ref[i] * ref[i]]
  let signal = 0
  let error = 0
  for (let i = 0; i < n; i++) {
    const t = (dot / power) * ref[i]
    signal += t * t
    error += (got[i] - t) ** 2
  }
  return 10 * Math.log10(signal / error)
}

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
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.setViewportSize({ width: 1440, height: 900 })
  const shot = (name) => page.screenshot({ path: file(`${name}.png`) })

  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 1_800_000 })
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const state = () => call('get_state', { detail: true })
  const clips = async () => (await state()).tracks.flatMap((t) => t.clips.map((c) => ({ ...c, track: t })))
  // El audio separado se guarda en los datos de la app.
  const stem = (label) => join(file('userdata/separado'), readdirSync(file('userdata/separado')).find((n) => n.endsWith(`-${label}.flac`)))
  const clipBox = (id) => page.locator(`.tl-clip[data-clip-id="${id}"]`)

  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  const imported = await call('media_import', { paths: [file('mezcla.mp4'), file('discord.mp4')], addToTimeline: true })
  const [mixed, discord] = imported.map((i) => i.clipId)

  // ---------- transición arrastrada a la unión ----------
  await page.getByRole('tab', { name: 'Transiciones' }).click()
  await page.waitForTimeout(400)
  const card = page.locator('.library .lib-card').nth(2)
  const second = await clipBox(discord).boundingBox()
  const from = await card.boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 90, from.y + 90, { steps: 4 })
  await page.mouse.move(second.x + 6, second.y + second.height / 2, { steps: 12 })
  await page.mouse.move(second.x + 4, second.y + second.height / 2, { steps: 2 })
  await page.waitForTimeout(300)
  await shot('arrastrando')
  check('mientras se arrastra se marca la unión', (await page.locator('.tl-cut.target').count()) === 1)
  await page.mouse.up()
  await page.waitForTimeout(500)
  const dropped = (await clips()).find((c) => c.id === discord)
  check('soltar en la unión pone la transición', Boolean(dropped.transition), dropped.transition?.type)
  check('las marcas desaparecen', (await page.locator('.tl-cut').count()) === 0)
  await shot('transicion')
  await call('undo')
  check('se deshace', !(await clips()).find((c) => c.id === discord).transition)

  // ---------- separar voces con las pistas del archivo ----------
  await clipBox(discord).click()
  await page.getByRole('button', { name: 'Separar voces' }).click()
  await page.getByText(/en su pista/).waitFor({ timeout: 600_000 })
  let all = await clips()
  const voices = all.find((c) => c.track.name === 'Voces')
  const game = all.find((c) => c.track.name === 'Juego')
  check('Discord: crea las pistas Voces y Juego', Boolean(voices && game))
  check('silencia el clip original', all.find((c) => c.id === discord).muted === true)
  check('alineadas con el video', voices && Math.abs(voices.start - all.find((c) => c.id === discord).start) < 0.05)
  const voicesScore = likeness(stem('voces'))
  check('la pista de voces es la voz sin la música', voicesScore > 15, `${voicesScore.toFixed(1)} dB`)
  await page.waitForTimeout(800)
  await shot('pistas-discord')

  // ---------- separar con la red neuronal ----------
  const started = Date.now()
  const result = await call('separate_audio', { clipId: mixed })
  console.log(`     separación con IA: ${((Date.now() - started) / 1000).toFixed(1)} s`)
  check('una sola pista: usa la IA', result.method === 'ai')
  all = await clips()
  const clean = all.find((c) => c.track.name === 'Voz')
  const rest = all.find((c) => c.track.name === 'Fondo')
  check('crea las pistas Voz y Fondo', Boolean(clean && rest))
  const before = likeness(file('mezcla.mp4'))
  const after = likeness(stem('voz'))
  check('la voz queda mucho más limpia', after - before > 6, `${before.toFixed(1)} → ${after.toFixed(1)} dB`)
  await page.waitForTimeout(800)
  await shot('pistas-ia')

  const heard = await call('transcribe', { language: 'es', addSubtitles: true })
  const said = heard.segments.map((s) => s.text).join(' ')
  console.log(`     ${said}`)
  check('subtítulos a partir de las voces separadas', /izquierda/i.test(said) && /cur/i.test(said))

  const exported = await call('export_video', { path: file('salida.mp4'), resolution: 360 })
  check('se exporta', existsSync(exported.path))

  // ---------- controles propios ----------
  check('no quedan controles genéricos', (await page.locator('select, input[type=checkbox], input[type=color]').count()) === 0)
  await page.getByRole('banner').getByRole('combobox', { name: 'Formato del video' }).click()
  await page.waitForTimeout(400)
  await shot('formato')
  await page.getByRole('option', { name: /Reels/ }).click()
  check('el desplegable de formato cambia el video', (await state()).settings.format === 'reels')
  await call('undo')
  await page.getByRole('tab', { name: 'Texto' }).click()
  await page.getByRole('button', { name: 'Exportar' }).hover()
  await shot('texto')
  const title = (await clips()).find((c) => c.kind === 'text')
  await call('seek', { time: title.start + 0.2 })
  await clipBox(title.id).click()
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: 'Color del texto' }).click()
  await page.waitForTimeout(400)
  check('se abre el selector de color propio', (await page.getByRole('dialog', { name: 'Color del texto' }).count()) === 1)
  await shot('color')
  await page.keyboard.press('Escape')
  await page.locator('.topbar [aria-label="Deshacer"]').hover()
  await page.waitForTimeout(900)
  await shot('ayuda')
  await page.setViewportSize({ width: 1100, height: 680 })
  await page.waitForTimeout(600)
  await page.getByRole('banner').getByRole('combobox', { name: 'Formato del video' }).click()
  await page.waitForTimeout(400)
  await shot('formato-1100')
  await page.keyboard.press('Escape')
  await client.close()
} catch (error) {
  failures++
  console.log('FALLO:', error.message.slice(0, 900))
  await (await app.firstWindow()).screenshot({ path: file('fallo.png') }).catch(() => {})
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 10) : 'ninguno')
  console.log(`fallos: ${failures}`)
  if (failures) process.exitCode = 1
  await app.close().catch(() => {})
}
