// Sonidos, subtítulos con pistas de voz separadas, quitar fondos y selector de modelos, en la app real.
// Uso: npm run build && node tests/e2e/features.mjs <carpeta> [foto-con-sujeto]
// La primera vez descarga los modelos (o usa HEXCUT_WHISPER_DIR y HEXCUT_CUTOUT_DIR).
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])

// Voz sintética en su propia pista; la mezcla y el "juego" llevan un ruido fuerte que la tapa,
// como en las grabaciones de Discord.
writeFileSync(
  file('voz.ps1'),
  `\ufeffAdd-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$es = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'es-*' } | Select-Object -First 1
if ($es) { $s.SelectVoice($es.VoiceInfo.Name) }
$s.SetOutputToWaveFile('${file('voz.wav')}')
$s.Speak('Hola, este es mi editor de video. Hoy vamos a probar los subtítulos automáticos.')
$s.Dispose()
`,
  'utf16le'
)
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file('voz.ps1')])
ffmpeg(
  '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=45',
  '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.6:duration=45',
  '-i', file('voz.wav'),
  // La voz empieza en el segundo 32: antes, solo ruido.
  '-filter_complex', '[2:a]adelay=32000:all=1,apad=whole_dur=45[voz];[voz]asplit[v1][v2];[1:a][v1]amix=inputs=2:normalize=0[mezcla]',
  '-map', '0:v', '-map', '[mezcla]', '-map', '1:a', '-map', '[v2]',
  '-metadata:s:a:0', 'handler_name=0:all', '-metadata:s:a:1', 'handler_name=0:application', '-metadata:s:a:2', 'handler_name=123:voice',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-t', '45', file('clip.mp4')
)
if (process.argv[3]) copyFileSync(process.argv[3], file('foto.jpg'))
else ffmpeg('-f', 'lavfi', '-i', 'gradients=s=900x900:c0=0x224466:c1=0x88aacc:d=1', '-vf', "drawbox=x=250:y=200:w=400:h=500:color=0xcc3322:t=fill", '-frames:v', '1', file('foto.jpg'))

// El chat solo se ve con una cuenta aceptada en este perfil.
mkdirSync(file('userdata'), { recursive: true })
writeFileSync(file('userdata/ai.json'), JSON.stringify({ claude: true, gemini: true }))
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
    for (const image of result.content.filter((c) => c.type === 'image')) writeFileSync(file('vista.jpg'), Buffer.from(image.data, 'base64'))
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const clips = async () => (await call('get_state', { detail: true })).tracks.flatMap((t) => t.clips.map((c) => ({ ...c, track: t })))
  const idle = () => page.waitForFunction(() => !document.querySelector('.busy, [data-busy]'), undefined, { timeout: 600_000 }).catch(() => {})

  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()

  // ---------- subtítulos ----------
  await call('media_import', { paths: [file('clip.mp4')], addToTimeline: true })
  await page.getByRole('tab', { name: 'Texto' }).click()
  await shot('texto')
  const started = Date.now()
  await page.getByRole('button', { name: 'Subtítulos automáticos' }).click()
  await page.getByText(/subtítulos añadidos|No se detectó voz/).waitFor({ timeout: 900_000 })
  const subtitles = (await clips()).filter((c) => c.kind === 'text')
  const said = subtitles.map((c) => c.text.content).join(' ')
  console.log(`     (${((Date.now() - started) / 1000).toFixed(1)} s) ${said}`)
  check('subtítulos con el texto dicho', /editor de v[ií]deo/i.test(said) && /subt[ií]tulos/i.test(said))
  check('en su momento (la voz empieza en el segundo 32)', subtitles.length > 0 && Math.abs(subtitles[0].start - 32) < 1, `empieza en ${subtitles[0]?.start}`)
  check('sin subtítulos de un solo signo', subtitles.every((c) => /\p{L}/u.test(c.text.content)))
  await call('seek', { time: (subtitles[0]?.start ?? 32) + 0.5 })
  await page.waitForTimeout(600)
  await shot('subtitulos')

  // ---------- sonidos ----------
  await page.getByRole('tab', { name: 'Sonidos' }).click()
  await page.waitForTimeout(400)
  await shot('sonidos')
  await page.getByRole('button', { name: 'Escuchar Whoosh 1', exact: true }).click()
  await page.waitForTimeout(150)
  check('el sonido se escucha', (await page.getByRole('button', { name: 'Detener Whoosh 1', exact: true }).count()) === 1)
  await call('seek', { time: 2 })
  await page.getByRole('button', { name: /Añadir Whoosh 2/ }).click()
  await page.waitForTimeout(800)
  let sounds = (await clips()).filter((c) => c.kind === 'audio')
  check('el + lo pone en una pista de audio en el cabezal', sounds.length === 1 && sounds[0].track.kind === 'audio' && Math.abs(sounds[0].start - 2) < 0.1, `inicio ${sounds[0]?.start}`)
  const lane = await page.locator('.tl-filler-lane').boundingBox()
  await page.locator('.sound-row').nth(2).dragTo(page.locator('.tl-filler-lane'), { targetPosition: { x: 400, y: lane.height / 2 } })
  await page.waitForTimeout(800)
  sounds = (await clips()).filter((c) => c.kind === 'audio')
  check('arrastrar a la línea de tiempo lo añade', sounds.length === 2, `${sounds.length} clips de audio`)
  const added = await call('sound_add', { id: 'riser-01', time: 10, volume: 0.5 })
  check('la IA puede añadir sonidos', Boolean(added.clipId))
  const found = await call('catalog', { type: 'sounds', query: 'golpe' })
  check('la IA puede buscarlos', found.total === 8, `${found.total}`)
  await shot('sonidos-puestos')

  // ---------- quitar fondo ----------
  const imported = await call('media_import', { paths: [file('foto.jpg')], addToTimeline: true })
  const imageId = imported[0].clipId
  const imageClip = (await clips()).find((c) => c.id === imageId)
  await call('seek', { time: imageClip.start + 1 })
  await page.getByText('Propiedades').first().click()
  await page.locator(`.tl-clip[data-clip-id="${imageId}"]`).click({ timeout: 3000 }).catch(async () => {
    await page.locator('.tl-clip', { hasText: 'foto' }).first().click()
  })
  await page.waitForTimeout(500)
  await shot('fondo-antes')
  const cutStarted = Date.now()
  await page.getByRole('button', { name: 'Quitar fondo' }).click()
  await page.getByText('Fondo quitado').waitFor({ timeout: 900_000 })
  console.log(`     recorte: ${((Date.now() - cutStarted) / 1000).toFixed(1)} s`)
  await idle()
  const state = await call('get_state')
  const cut = state.assets.find((a) => /sin fondo/.test(a.name))
  check('aparece la imagen sin fondo en la biblioteca', Boolean(cut), cut?.name)
  check('el clip usa la nueva imagen', (await clips()).find((c) => c.id === imageId).assetId === cut?.id)
  await page.waitForTimeout(800)
  await shot('fondo-despues')
  await page.getByRole('button', { name: 'Recuperar el fondo' }).click()
  check('se puede recuperar el fondo', (await clips()).find((c) => c.id === imageId).assetId !== cut?.id)
  await call('undo')
  const again = await call('remove_background', { clipIds: [imageId], quality: 'fast' })
  check('la IA puede quitar fondos', again.changed === 1, again.quality)
  await call('view', { time: imageClip.start + 1 })

  // ---------- exportación con sonidos y recorte ----------
  const exported = await call('export_video', { path: file('salida.mp4'), resolution: 360 })
  check('se exporta', existsSync(exported.path))

  // ---------- modelos ----------
  await page.getByText('Asistente IA').click()
  await page.waitForTimeout(6000)
  await shot('modelos')
  await page.locator('.model-picker button').first().click()
  await page.waitForTimeout(400)
  await shot('modelos-claude')
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Gemini', exact: true }).click()
  await page.locator('.model-picker button').first().click()
  await page.waitForTimeout(400)
  await shot('modelos-gemini')
  await page.keyboard.press('Escape')

  // ---------- reapertura ----------
  await call('project_save', { path: file('proyecto.hexcut') })
  await call('project_open', { path: file('proyecto.hexcut') })
  await page.waitForTimeout(1000)
  check('al reabrir siguen los sonidos y la imagen', (await clips()).filter((c) => c.kind === 'audio').length === 3)
  await client.close()
} catch (error) {
  failures++
  console.log('FALLO:', error.message.slice(0, 700))
  await (await app.firstWindow()).screenshot({ path: file('fallo.png') }).catch(() => {})
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 10) : 'ninguno')
  console.log(`fallos: ${failures}`)
  if (failures) process.exitCode = 1
  await app.close().catch(() => {})
}
