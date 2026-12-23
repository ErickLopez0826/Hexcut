// Subtítulos y escenas con voz real (voz sintética de Windows) y el motor whisper.
// La primera vez descarga el motor. Uso: npm run build && node tests/e2e/speech.mjs <carpeta>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)

const speech = 'Hola, este es mi editor de video. Hoy vamos a probar los subtítulos automáticos. Si todo funciona, este texto aparecerá en pantalla.'
writeFileSync(
  file('voz.ps1'),
  `Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$es = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'es-*' } | Select-Object -First 1
if ($es) { $s.SelectVoice($es.VoiceInfo.Name) }
$s.SetOutputToWaveFile('${file('voz.wav')}')
$s.Speak('${speech}')
$s.Dispose()
`,
  'utf16le'
)
writeFileSync(file('voz.ps1'), '\ufeff' + readFileSync(file('voz.ps1'), 'utf16le'), 'utf16le')
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file('voz.ps1')])
// Tres planos de colores con la voz encima.
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-f', 'lavfi', '-i', 'color=c=0x1b3a5c:s=1280x720:r=30:d=3',
  '-f', 'lavfi', '-i', 'smptebars=s=1280x720:r=30:d=3',
  '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=20',
  '-i', file('voz.wav'),
  '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]',
  '-map', '[v]', '-map', '3:a', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file('voz.mp4')
])

const app = await _electron.launch({
  args: ['.'],
  env: {
    ...process.env,
    HEXCUT_USER_DATA: file('userdata'),
    HEXCUT_PORT: '0',
    HEXCUT_WHISPER_DIR: join(process.env.APPDATA, 'Hexcut', 'whisper')
  }
})
const errors = []
let failed = false
try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}) => {
    const started = Date.now()
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 1_800_000 })
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
    for (const image of result.content.filter((c) => c.type === 'image')) {
      writeFileSync(file('vista.jpg'), Buffer.from(image.data, 'base64'))
    }
    console.log(`\n> ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)\n${text.slice(0, 900)}`)
    if (result.isError) throw new Error(text)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }

  const [{ clipId }] = await call('media_import', { paths: [file('voz.mp4')], addToTimeline: true })
  const heard = await call('transcribe', { language: 'es', addSubtitles: true })
  if (!/subt[ií]tulos/i.test(heard.segments.map((s) => s.text).join(' '))) throw new Error('La transcripción no coincide')
  const scenes = await call('detect_scenes', { clipId, split: true })
  if (scenes.times.length < 2) throw new Error('No se detectaron los dos cambios de plano')
  await call('view', { count: 6 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: file('ventana.png') })
  await client.close()
} catch (error) {
  failed = true
  console.error('\nFALLO:', error.message.slice(0, 900))
} finally {
  console.log('\nerrores de consola:', errors.length ? errors.slice(0, 8) : 'ninguno')
  await app.close()
}
process.exit(failed ? 1 : 0)
