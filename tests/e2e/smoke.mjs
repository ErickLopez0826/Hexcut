// Prueba de extremo a extremo: abre la app real y la maneja por MCP, como haría una IA.
// Uso: npm run build && node tests/e2e/smoke.mjs <carpeta-de-salida>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2] ?? join(tmpdir(), 'hexcut-e2e'))
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])

// Video de 8 s con tono y un silencio en medio (3 s – 5 s), y una imagen.
ffmpeg(
  '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8',
  '-f', 'lavfi', '-i', "aevalsrc='if(between(t,3,5),0,0.4*sin(2*PI*330*t))':s=48000:d=8",
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('prueba.mp4')
)
ffmpeg('-f', 'lavfi', '-i', 'smptebars=size=800x600', '-frames:v', '1', file('barras.png'))

const app = await _electron.launch({
  ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE } : {}),
  args: process.env.HEXCUT_EXE ? [] : ['.'],
  env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' }
})
const errors = []
let failed = false
try {
  const page = await app.firstWindow()
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } })
  )
  const tools = (await client.listTools()).tools.map((t) => t.name)
  console.log(`herramientas MCP (${tools.length}):`, tools.join(' '))

  let shots = 0
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 300_000 })
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
    for (const image of result.content.filter((c) => c.type === 'image')) {
      writeFileSync(file(`vista-${++shots}.jpg`), Buffer.from(image.data, 'base64'))
    }
    console.log(`\n> ${name} ${JSON.stringify(args).slice(0, 160)}\n${result.isError ? 'ERROR ' : ''}${text.slice(0, 700)}`)
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }

  const imported = await call('media_import', { paths: [file('prueba.mp4'), file('barras.png')], addToTimeline: true })
  const clipId = imported[0].clipId
  await call('clip_addText', { content: 'Hola desde la IA', start: 0, duration: 3, y: 0.3 })
  await call('view', { time: 1 })
  const silences = await call('remove_silences', { clipId })
  if (!silences.applied || silences.removedSeconds < 1.5) throw new Error('No se quitó el silencio')
  await call('batch', {
    commands: [
      { name: 'clip.split', params: { time: 2 } },
      { name: 'marker.add', params: { time: 2, label: 'corte' } }
    ]
  })
  const state = await call('get_state')
  const second = state.tracks.flatMap((t) => t.clips).find((c) => c.kind === 'video' && Math.abs(c.start - 2) < 0.05)
  await call('clip_update', { clipIds: [second.id], transition: { type: 'hex', duration: 0.8 }, filter: 'cinema' })
  await call('view', { count: 9 })
  await call('project_settings', { format: 'reels', fit: 'blur' })
  await call('view', { time: 2.35, width: 540 })
  await call('project_settings', { format: 'youtube', fit: 'contain' })
  const exported = await call('export_video', { path: file('salida.mp4'), resolution: 720 })
  const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,nb_frames,duration', '-of', 'compact', exported.path]).toString()
  console.log('\nffprobe del exportado:\n' + probe)
  ffmpeg('-i', exported.path, '-vf', 'fps=1,scale=384:-1,tile=3x3', '-frames:v', '1', file('salida-hoja.jpg'))
  const levels = execFileSync('ffmpeg', ['-hide_banner', '-i', exported.path, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { stdio: 'pipe' })
  void levels
  await call('project_save', { path: file('proyecto.hexcut') })
  await call('project_open', { path: file('proyecto.hexcut') })
  await call('seek', { time: 1 })

  await page.waitForTimeout(800)
  await page.screenshot({ path: file('ventana.png') })
  // Reproducción real durante un segundo.
  await page.keyboard.press('Space')
  await page.waitForTimeout(1500)
  await page.keyboard.press('Space')
  console.log('cursor tras reproducir:', (await call('get_state')).cursor)
  await client.close()
} catch (error) {
  failed = true
  console.error('\nFALLO:', error.message)
} finally {
  console.log('\nerrores de consola:', errors.length ? errors.slice(0, 15) : 'ninguno')
  await app.close()
}
process.exit(failed ? 1 : 0)
