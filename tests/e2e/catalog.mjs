// Aplica TODO el catálogo en la app real: detecta sombreadores que no compilan y efectos que no hacen nada.
// Uso: node tests/e2e/catalog.mjs <carpeta>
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
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])
ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=1280x720', '-frames:v', '1', file('a.png'))
ffmpeg('-f', 'lavfi', '-i', 'smptebars=s=1280x720', '-frames:v', '1', file('b.png'))

const app = await _electron.launch({ args: ['.'], env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' } })
const errors = []
const broken = []
try {
  const page = await app.firstWindow()
  page.on('console', (m) => {
    if (m.text().includes('no compila')) broken.push(m.text().slice(0, 200))
    else if (m.type() === 'error' || /program not valid|getProgramInfoLog/.test(m.text())) errors.push(m.text().slice(0, 300))
  })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'catalogo', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 })
    const text = result.content.find((c) => c.type === 'text')?.text ?? ''
    if (result.isError) throw new Error(`${name} ${JSON.stringify(args).slice(0, 120)}: ${text}`)
    const image = result.content.find((c) => c.type === 'image')
    if (image) return Buffer.from(image.data, 'base64')
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const everything = async (type) => {
    const items = []
    for (let offset = 0; ; offset += 60) {
      const page = await call('catalog', { type, offset })
      items.push(...page.items)
      if (items.length >= page.total) return items
    }
  }

  await call('project_settings', { background: '#606060' })
  const [a, b] = await call('media_import', { paths: [file('a.png'), file('b.png')] })
  const first = (await call('clip_add', { assetId: a.assetId, start: 0, duration: 2 })).clipId
  const second = (await call('clip_add', { assetId: b.assetId, start: 2, duration: 2 })).clipId

  let started = Date.now()
  const transitions = process.env.SKIP_TRANSITIONS ? [] : await everything('transitions')
  for (const { id } of transitions) {
    await call('clip_update', { clipIds: [second], transition: { type: id, duration: 1 } })
    await call('view', { time: 2.5, width: 320 })
  }
  console.log(`transiciones probadas: ${transitions.length} en ${((Date.now() - started) / 1000).toFixed(0)} s; sin compilar: ${broken.length}`)
  await call('clip_update', { clipIds: [second], transition: null })

  await call('clip_update', { clipIds: [first], transform: { scale: 0.6 } })
  const plain = await call('view', { time: 1, width: 320 })
  const unchanged = []
  const effects = await everything('effects')
  for (const { id } of effects) {
    const before = errors.length
    await call('clip_update', { clipIds: [first], effects: [{ type: id, amount: 0.8 }] })
    const image = await call('view', { time: 0.4, width: 320 })
    if (errors.length > before) console.log('  el efecto', id, 'da error:', errors.at(-1))
    if (image.equals(plain)) unchanged.push(id)
    writeFileSync(file(`efecto-${id}.jpg`), image)
  }
  await call('clip_update', { clipIds: [first], effects: [] })
  console.log(`efectos probados: ${effects.length}; sin cambio visible: ${unchanged.join(', ') || 'ninguno'}`)

  const filters = await everything('filters')
  const same = []
  for (const { id } of filters) {
    await call('clip_update', { clipIds: [first], filter: id })
    const image = await call('view', { time: 1, width: 320 })
    if (id !== 'none' && image.equals(plain)) same.push(id)
    writeFileSync(file(`filtro-${id}.jpg`), image)
  }
  await call('clip_update', { clipIds: [first], filter: 'none' })
  console.log(`filtros probados: ${filters.length}; sin cambio visible: ${same.join(', ') || 'ninguno'}`)

  const styles = await everything('textStyles')
  for (const [i, preset] of styles.entries()) {
    await call('clip_addText', { content: preset.name, start: 10 + i * 2, duration: 2, style: preset.style, y: preset.y ?? 0, animation: preset.animation })
  }
  for (let at = 0; at < styles.length; at += 24) {
    const sheet = await call('view', { times: styles.slice(at, at + 24).map((_, i) => 10 + (at + i) * 2 + 1.6), width: 320 })
    writeFileSync(file(`textos-${at / 24 + 1}.jpg`), sheet)
  }
  console.log(`estilos de texto probados: ${styles.length}`)

  const animations = await everything('animations')
  for (const animation of animations) {
    const slot = animation.category === 'loop' ? 'loop' : 'in'
    await call('clip_update', { clipIds: [first], animation: { in: null, out: null, loop: null, [slot]: animation.id } })
    await call('view', { time: 0.2, width: 320 })
  }
  console.log(`animaciones probadas: ${animations.length}`)
  await client.close()
} catch (error) {
  console.log('FALLO:', error.message.slice(0, 800))
  process.exitCode = 1
} finally {
  for (const line of broken.slice(0, 12)) console.log(' ', line.replace(/\n/g, ' '))
  console.log('errores de consola:', errors.length ? [...new Set(errors)].slice(0, 8) : 'ninguno')
  if (errors.length || broken.length) process.exitCode = 1
  await app.close()
}
