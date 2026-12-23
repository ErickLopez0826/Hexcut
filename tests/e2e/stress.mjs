// Muchos cortes: recorre cientos de clips y mide la memoria. Requiere largo.mp4 de perf.mjs.
// Uso: node tests/e2e/stress.mjs <carpeta-de-perf>
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
const file = (name) => join(out, name)
rmSync(file('userdata-stress'), { recursive: true, force: true })
const app = await _electron.launch({ args: ['.'], env: { ...process.env, HEXCUT_USER_DATA: file('userdata-stress'), HEXCUT_PORT: '0' } })
const errors = []
try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  const infoFile = file('userdata-stress/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'stress', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 })
    if (result.isError) throw new Error(result.content[0].text)
    return result
  }
  const memory = async (label) => {
    const metrics = await app.evaluate(({ app }) => app.getAppMetrics().map((m) => m.memory.workingSetSize))
    console.log(`${label}: ${Math.round(metrics.reduce((a, b) => a + b, 0) / 1024)} MB`)
  }
  await call('media_import', { paths: [file('largo.mp4')], addToTimeline: true })
  // 200 cortes de 1 s.
  await call('batch', { commands: Array.from({ length: 199 }, (_, i) => ({ name: 'clip.split', params: { time: i + 1 } })) })
  await call('timeline_removeRanges', { ranges: [{ start: 200, end: 600 }] })
  await memory('200 clips, antes de recorrerlos')
  for (let block = 0; block < 8; block++) {
    const started = Date.now()
    await call('view', { times: Array.from({ length: 24 }, (_, i) => block * 24 + i + 0.5) })
    await memory(`vistos ${(block + 1) * 24} clips (${((Date.now() - started) / 1000).toFixed(1)} s)`)
  }
  const started = Date.now()
  await call('export_video', { path: file('cortes.mp4'), resolution: 720, overwrite: true })
  console.log(`exportar 200 s con 200 clips: ${((Date.now() - started) / 1000).toFixed(1)} s`)
  await memory('tras exportar')
  await client.close()
} catch (error) {
  console.log('FALLO:', error.message.slice(0, 600))
  process.exitCode = 1
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 6) : 'ninguno')
  await app.close()
}
