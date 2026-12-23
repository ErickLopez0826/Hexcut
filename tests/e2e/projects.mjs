// Ni la IA ni abrir un archivo pueden pisar el proyecto que estaba abierto.
// Uso: npm run build && node tests/e2e/projects.mjs <carpeta>
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const userData = file('userdata')

const app = await _electron.launch({
  ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
  env: { ...process.env, HEXCUT_USER_DATA: userData, HEXCUT_PORT: '0' }
})
const errors = []
let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}

/** Los textos de cada proyecto guardado en la biblioteca, y si están protegidos. */
function library() {
  const root = join(userData, 'proyectos')
  if (!existsSync(root)) return []
  return readdirSync(root)
    .filter((id) => existsSync(join(root, id, 'project.hexcut')))
    .map((id) => JSON.parse(readFileSync(join(root, id, 'project.hexcut'), 'utf8')))
    .map((p) =>
      p.tracks
        .flatMap((t) => t.clips.filter((c) => c.text).map((c) => `${c.text.content}${c.aiLock ? ' (protegido)' : ''}`))
        .join(', ')
    )
    .sort()
}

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
    const result = await client.callTool({ name, arguments: args })
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const settle = () => page.waitForTimeout(1500)

  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  await call('clip_addText', { content: 'primero', start: 0 })
  await settle()

  await call('project_new', {})
  await settle()
  check('project_new de la IA conserva el anterior', library().join(' | ') === ' | primero', library().join(' | '))

  await call('clip_addText', { content: 'segundo', start: 0 })
  await settle()
  await call('project_save', { path: file('copia.hexcut') })
  await call('project_new', {})
  await call('clip_addText', { content: 'tercero', start: 0 })
  await settle()
  await page.locator('.tl-clip', { hasText: 'tercero' }).click({ button: 'right' })
  await page.getByText('Proteger de la IA').click()
  await settle()

  await call('project_open', { path: file('copia.hexcut') })
  await settle()
  const after = library().join(' | ')
  check('project_open no pisa el proyecto abierto', after.includes('tercero (protegido)'), after)
  check('lo abierto entra como proyecto nuevo', library().filter((p) => p === 'segundo').length === 2, after)

  writeFileSync(file('roto.hexcut'), '{ esto no es un proyecto')
  const before = library().join(' | ')
  const failed = await call('project_open', { path: file('roto.hexcut') }).then(() => false, () => true)
  await settle()
  check('un archivo roto avisa y no cambia nada', failed && library().join(' | ') === before, library().join(' | '))

  await client.close()
} catch (error) {
  failures++
  console.log('FALLO:', error.message.slice(0, 700))
} finally {
  await app.close()
}
console.log(errors.length ? `consola: ${errors.slice(0, 5).join(' | ')}` : 'errores de consola: ninguno')
console.log(`fallos: ${failures}`)
process.exit(failures ? 1 : 0)
