// La app en un equipo que no es el de quien desarrolla: carpetas con tildes y eñes, y sin NVIDIA.
// Uso: npm run build && node tests/e2e/equipo.mjs <carpeta> [modelos-ya-descargados]
// Sin el segundo argumento descarga unos 600 MB. Con él (la carpeta de datos de Hexcut) los enlaza.
import { execFileSync } from 'node:child_process'
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
const seed = process.argv[3]
rmSync(out, { recursive: true, force: true })
const home = join(out, 'José Peña ñandú')
mkdirSync(home, { recursive: true })
const file = (name) => join(home, name)

writeFileSync(
  join(out, 'voz.ps1'),
  `\ufeffAdd-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$es = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'es-*' } | Select-Object -First 1
if ($es) { $s.SelectVoice($es.VoiceInfo.Name) }
$s.SetOutputToWaveFile('${join(out, 'voz.wav')}')
$s.Speak('Hola, este es mi editor de video. Hoy vamos a probar los subtítulos automáticos.')
$s.Dispose()
`,
  'utf16le'
)
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(out, 'voz.ps1')])
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8', '-i', join(out, 'voz.wav'),
  '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-t', '8', file('año nuevo.mp4')])
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'gradients=s=900x900:d=1', '-frames:v', '1', file('cumpleaños.jpg')])

/** Enlaces duros: mismos datos sin ocupar más disco. */
function link(from, to) {
  if (!existsSync(from)) return
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name === 'cache') continue
    if (entry.isDirectory()) link(join(from, entry.name), join(to, entry.name))
    else linkSync(join(from, entry.name), join(to, entry.name))
  }
}

let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}
const errors = []

async function session(name, fake, run) {
  const userData = file(name)
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'ai.json'), '{}')
  // El equipo modesto descarga de verdad; el otro reutiliza lo que ya hay.
  if (seed && !fake) for (const folder of ['whisper', 'quitafondos', 'separador']) link(join(seed, folder), join(userData, folder))
  const env = { ...process.env, HEXCUT_USER_DATA: userData, HEXCUT_PORT: '0' }
  for (const key of ['HEXCUT_WHISPER_DIR', 'HEXCUT_CUTOUT_DIR', 'HEXCUT_SEPARATE_DIR', 'HEXCUT_FAKE_SYSTEM']) delete env[key]
  if (fake) env.HEXCUT_FAKE_SYSTEM = JSON.stringify(fake)
  const app = await _electron.launch({
    ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
    env
  })
  try {
    const page = await app.firstWindow()
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
    await page.setViewportSize({ width: 1100, height: 680 })
    const infoFile = join(userData, 'mcp.json')
    for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
    const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
    const client = new Client({ name: 'e2e', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
    const call = async (tool, args = {}) => {
      const result = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 1_800_000 })
      const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
      if (result.isError) throw new Error(`${tool}: ${text}`)
      return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
    }
    const clips = async () => (await call('get_state', { detail: true })).tracks.flatMap((t) => t.clips)
    await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
    await run({ page, call, clips, userData, shot: (label) => page.screenshot({ path: join(out, `${label}.png`) }) })
    await client.close()
  } finally {
    await app.close()
  }
}

/** Abre «Tu equipo», comprueba lo que dice y la cierra con Escape. */
async function dialog({ page, shot }, label, expected) {
  await page.getByRole('button', { name: 'Tu equipo', exact: true }).click()
  await page.getByText('Subtítulos automáticos').last().waitFor()
  await page.waitForTimeout(500)
  await shot(label)
  const text = await page.locator('body').innerText()
  for (const [what, pattern] of expected) check(what, pattern.test(text))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check('Escape cierra la ventana', (await page.getByText('Cifras orientativas').count()) === 0)
}

async function subtitles({ page, clips, shot }, label) {
  // El aviso de la vez anterior no debe contar como resultado de esta.
  await page.getByText(/subtítulos añadidos/).waitFor({ state: 'hidden', timeout: 30_000 })
  const started = Date.now()
  await page.getByRole('button', { name: 'Subtítulos automáticos' }).click()
  await page.getByText(/subtítulos añadidos|No se detectó voz|whisper falló|Error/).first().waitFor({ timeout: 900_000 })
  const said = (await clips()).filter((c) => c.kind === 'text').map((c) => c.text.content).join(' ')
  console.log(`     (${((Date.now() - started) / 1000).toFixed(1)} s) ${said}`)
  await shot(label)
  check(`${label}: escribe lo que se dice`, /editor de v[ií]deo/i.test(said) && /subt[ií]tulos/i.test(said))
}

async function quality(page, option) {
  await page.getByRole('combobox', { name: 'Calidad de los subtítulos' }).or(page.getByRole('button', { name: 'Calidad de los subtítulos' })).click()
  await page.getByRole('option', { name: option }).click()
}

try {
  // ---------- un portátil modesto, sin NVIDIA ----------
  await session('modesto', { ramGB: 7.8, threads: 4, cpu: 'Procesador de prueba', gpu: null }, async (s) => {
    const { page, call, userData } = s
    await dialog(s, 'equipo-modesto', [
      ['muestra el equipo', /Procesador de prueba/],
      ['dice que no hay gráfica', /No detectada/],
      ['avisa de lo lento y lo limitado', /Lento[\s\S]*Con límites/]
    ])
    await call('media_import', { paths: [file('año nuevo.mp4')], addToTimeline: true })
    await page.getByRole('tab', { name: 'Texto' }).click()
    const hint = page.getByText(/En el procesador: unos \d+ min/)
    check('dice que irá en el procesador', await hint.waitFor({ timeout: 10_000 }).then(() => true, () => false))
    check('la calidad automática es la ligera', await page.getByText('Automática (ligera)').isVisible())
    await s.shot('texto-modesto')
    await subtitles(s, 'subtitulos-procesador')
    check('solo descarga el motor de procesador', existsSync(join(userData, 'whisper')) && readdirSync(join(userData, 'whisper')).some((n) => n.endsWith('-cpu')))
  })

  // ---------- este equipo, con las carpetas con tildes ----------
  await session('completo', null, async (s) => {
    const { page, call, clips } = s
    await dialog(s, 'equipo-real', [['reconoce la gráfica', /NVIDIA/]])
    await call('media_import', { paths: [file('año nuevo.mp4')], addToTimeline: true })
    await page.getByRole('tab', { name: 'Texto' }).click()
    await s.shot('texto-real')
    await subtitles(s, 'subtitulos-grafica')
    await quality(page, 'Equilibrada')
    await subtitles(s, 'subtitulos-equilibrada')
    check('la equilibrada usa su modelo', existsSync(join(s.userData, 'whisper', 'ggml-large-v3-turbo-q5_0.bin')))

    const video = (await clips()).find((c) => c.kind === 'video')
    await call('separate_audio', { clipId: video.id })
    check('separa la voz en una carpeta con tildes', (await clips()).filter((c) => c.kind === 'audio').length === 2)
    const image = await call('media_import', { paths: [file('cumpleaños.jpg')], addToTimeline: true })
    await call('remove_background', { clipIds: [image[0].clipId], quality: 'fast' })
    check('quita el fondo en una carpeta con tildes', (await call('get_state')).assets.some((a) => /sin fondo/.test(a.name)))
    const exported = await call('export_video', { path: file('resultado año.mp4'), resolution: 360 })
    check('exporta con tildes en la ruta', existsSync(exported.path))
  })
} catch (error) {
  failures++
  console.log('FALLO:', error.message.slice(0, 900))
}
console.log(errors.length ? `consola: ${errors.slice(0, 5).join(' | ')}` : 'errores de consola: ninguno')
console.log(`fallos: ${failures}`)
process.exit(failures ? 1 : 0)
