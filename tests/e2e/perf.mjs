// Rendimiento con material largo en 1080p. Uso: node tests/e2e/perf.mjs <carpeta>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const video = file('largo.mp4')
if (!existsSync(video)) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=600', '-f', 'lavfi', '-i', 'sine=f=300:d=600',
    '-c:v', 'h264_nvenc', '-b:v', '8M', '-g', '60', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video])
}
rmSync(file('userdata'), { recursive: true, force: true })
const app = await _electron.launch({ args: ['.'], env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' } })
const errors = []
try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'perf', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const timed = async (label, name, args = {}) => {
    const started = Date.now()
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 900_000 })
    if (result.isError) throw new Error(result.content[0].text)
    console.log(`${label}: ${((Date.now() - started) / 1000).toFixed(2)} s`)
    return result
  }
  const memory = async () => {
    const metrics = await app.evaluate(({ app }) => app.getAppMetrics().map((m) => m.memory.workingSetSize))
    console.log(`memoria total de la app: ${Math.round(metrics.reduce((a, b) => a + b, 0) / 1024)} MB`)
  }

  await timed('importar 10 min 1080p', 'media_import', { paths: [video], addToTimeline: true })
  await page.waitForTimeout(3000)
  await memory()
  await timed('ver fotograma al inicio', 'view', { time: 1 })
  await timed('saltar al minuto 8', 'view', { time: 480 })
  await timed('12 capturas repartidas', 'view', { count: 12 })

  // Fluidez: cuántos fotogramas distintos muestra el contador en 5 s.
  await page.evaluate(() => {
    const label = document.querySelector('.transport .time')
    window.__seen = 0
    new MutationObserver(() => window.__seen++).observe(label, { childList: true, characterData: true, subtree: true })
  })
  await page.mouse.click(10, 300)
  await page.keyboard.press('Home')
  await page.keyboard.press('Space')
  await page.waitForTimeout(5000)
  const shown = await page.locator('.transport .time').first().textContent()
  await page.keyboard.press('Space')
  console.log(`reproducción 5 s: llegó a ${shown}, ${await page.evaluate(() => window.__seen)} actualizaciones`)
  await memory()

  await timed('dejar solo 60 s', 'timeline_removeRanges', { ranges: [{ start: 60, end: 600 }] })
  await timed('exportar 60 s a 1080p', 'export_video', { path: file('salida.mp4'), resolution: 1080, overwrite: true })
  console.log(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,duration', '-of', 'compact', file('salida.mp4')]).toString())
  await memory()
  await client.close()
} catch (error) {
  console.log('FALLO:', error.message.slice(0, 600))
  process.exitCode = 1
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 8) : 'ninguno')
  await app.close()
}
