// Comprueba el puente stdio de la app instalada, tal como lo lanzaría una IA externa.
// Uso: node tests/e2e/bridge.mjs <Hexcut.exe>
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { _electron } from 'playwright-core'

const exe = resolve(process.argv[2])
const userData = mkdtempSync(join(tmpdir(), 'hexcut-bridge-'))
const app = await _electron.launch({
  executablePath: exe,
  env: { ...process.env, HEXCUT_USER_DATA: userData, HEXCUT_PORT: '0' }
})
let failed = false
try {
  const page = await app.firstWindow()
  await page.waitForSelector('.topbar')
  const client = new Client({ name: 'puente', version: '1' })
  await client.connect(
    new StdioClientTransport({
      command: exe,
      args: [join(dirname(exe), 'resources', 'mcp', 'stdio.mjs')],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HEXCUT_MCP_FILE: join(userData, 'mcp.json') }
    })
  )
  const { tools } = await client.listTools()
  const state = await client.callTool({ name: 'get_state', arguments: {} })
  console.log(`puente OK: ${tools.length} herramientas; ${state.content[0].text.slice(0, 80)}…`)
  await client.close()
} catch (error) {
  failed = true
  console.log('FALLO:', error.message)
} finally {
  await app.close()
}
process.exit(failed ? 1 : 0)
