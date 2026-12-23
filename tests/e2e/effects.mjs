// Efectos que las demás pruebas no cubren. Uso: node tests/e2e/effects.mjs <carpeta>
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])
// Cuadro rojo sobre verde de croma, con tono; y dos fondos lisos.
ffmpeg('-f', 'lavfi', '-i', 'color=c=0x00d000:s=1280x720:r=30:d=4,drawbox=x=440:y=160:w=400:h=400:color=0xd03030:t=fill',
  '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('verde.mp4'))
ffmpeg('-f', 'lavfi', '-i', 'color=c=0x2040a0:s=1280x720', '-frames:v', '1', file('azul.png'))
ffmpeg('-f', 'lavfi', '-i', 'color=c=0xe0a020:s=1280x720', '-frames:v', '1', file('naranja.png'))

const app = await _electron.launch({ args: ['.'], env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' } })
const errors = []
try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'fx', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  let shot = ''
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 })
    const text = result.content.find((c) => c.type === 'text')?.text ?? ''
    if (result.isError) throw new Error(`${name}: ${text}`)
    const image = result.content.find((c) => c.type === 'image')
    if (image) writeFileSync(file(shot), Buffer.from(image.data, 'base64'))
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const [blue, green] = await call('media_import', { paths: [file('azul.png'), file('verde.mp4')] })
  const orange = (await call('media_import', { paths: [file('naranja.png')] }))[0]
  const add = async (assetId, args) => (await call('clip_add', { assetId, ...args })).clipId

  // Pantalla verde sobre el fondo azul.
  const back = await add(blue.assetId, { start: 0, duration: 4 })
  const top = await add(green.assetId, { start: 0 })
  await call('clip_update', { clipIds: [top], chroma: { color: '#00d000', tolerance: 0.4, softness: 0.2 } })
  shot = 'croma.jpg'
  await call('view', { time: 1, width: 640 })

  // Filtros, uno junto a otro.
  const filters = ['none', 'bw', 'sepia', 'vivid', 'cinema', 'cool', 'warm', 'vintage']
  await call('clip_update', { clipIds: [top], chroma: null })
  const sheets = []
  for (const filter of filters) {
    await call('clip_update', { clipIds: [top], filter })
    shot = `filtro-${filter}.jpg`
    await call('view', { time: 1, width: 240 })
    sheets.push(shot)
  }
  ffmpeg(...sheets.flatMap((s) => ['-i', file(s)]), '-filter_complex', 'xstack=inputs=8:layout=0_0|w0_0|w0*2_0|w0*3_0|0_h0|w0_h0|w0*2_h0|w0*3_h0', '-frames:v', '1', file('filtros.jpg'))

  // Animación: girar y encoger.
  await call('clip_update', { clipIds: [top], filter: 'none' })
  await call('clip_keyframes', { clipId: top, property: 'scale', points: [{ time: 0, value: 1, easing: 'linear' }, { time: 4, value: 0.3, easing: 'linear' }] })
  await call('clip_keyframes', { clipId: top, property: 'rotation', points: [{ time: 0, value: 0, easing: 'ease' }, { time: 4, value: 90, easing: 'linear' }] })
  shot = 'animacion.jpg'
  await call('view', { times: [0, 2, 3.9], width: 320 })

  // Todas las transiciones de azul a naranja, a mitad de camino.
  await call('project_new', {})
  const [a, b] = await call('media_import', { paths: [file('azul.png'), file('naranja.png')] })
  const types = ['fade', 'dissolve', 'slide-left', 'slide-up', 'wipe', 'zoom', 'hex']
  const times = []
  for (const [i, type] of types.entries()) {
    await add(a.assetId, { start: i * 2, duration: 1 })
    const next = await add(b.assetId, { start: i * 2 + 1, duration: 1 })
    await call('clip_update', { clipIds: [next], transition: { type, duration: 0.8 } })
    times.push(i * 2 + 1 + (type === 'fade' ? 0.6 : 0.35))
  }
  shot = 'transiciones.jpg'
  await call('view', { times, width: 320 })

  // Velocidad 2x y audio separado: el exportado debe durar la mitad y sonar.
  await call('project_new', {})
  const v = (await call('media_import', { paths: [file('verde.mp4')] }))[0]
  const clip = await add(v.assetId, {})
  await call('clip_speed', { clipId: clip, speed: 2 })
  await call('clip_detachAudio', { clipId: clip })
  await call('export_video', { path: file('rapido.mp4'), resolution: 360 })
  const duration = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file('rapido.mp4')]).toString().trim()
  const levels = spawnSync('ffmpeg', ['-hide_banner', '-i', file('rapido.mp4'), '-vn', '-af', 'volumedetect', '-f', 'null', '-']).stderr.toString()
  console.log('velocidad 2x: duración', duration, 's;', /mean_volume: [-\d.]+ dB/.exec(levels)?.[0], '; original: -21 dB aprox.')
  await client.close()
} catch (error) {
  console.log('FALLO:', error.message.slice(0, 600))
  process.exitCode = 1
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 6) : 'ninguno')
  await app.close()
}
