/** Sesiones de chat: abre Claude Code o Antigravity (Gemini) conectados al editor. */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { AiProvider, ChatEvent, ModelCatalog, ModelChoice } from '../shared/ipc.ts'
import { CLAUDE_MODELS, parseGeminiModels } from '../shared/models.ts'
import { INSTRUCTIONS, type McpInfo } from './mcp.ts'
import { cliPath, isConnected } from './accounts.ts'

const run = promisify(execFile)

const SYSTEM = `Eres el asistente de edición dentro de Hexcut. Responde en español, breve y claro.
Edita únicamente con las herramientas del servidor "hexcut". El usuario ve los cambios en vivo y puede deshacerlos.
${INSTRUCTIONS}`

const GEMINI_MODEL = process.env['HEXCUT_GEMINI_MODEL'] ?? 'gemini-4-neon-medium'
const CLAUDE_MODEL = process.env['HEXCUT_CLAUDE_MODEL']

let catalog: Promise<ModelCatalog> | null = null

/** Tras instalar o conectar una IA hay que volver a preguntar qué modelos tiene. */
export const forgetModels = () => {
  catalog = null
}

/** Lo que se puede elegir según los CLI instalados. */
export function listModels(): Promise<ModelCatalog> {
  catalog ??= Promise.all([
    run(cliPath('claude'), ['--version'], { windowsHide: true, timeout: 30_000 }).then(() => CLAUDE_MODELS, () => []),
    run(cliPath('gemini'), ['models'], { windowsHide: true, timeout: 60_000 }).then((r) => parseGeminiModels(r.stdout), () => [])
  ]).then(([claude, gemini]) => {
    // Un fallo puntual (sin red, sin sesión) no debe dejar la lista vacía hasta reiniciar.
    if (!gemini.length) catalog = null
    return { claude, gemini }
  })
  return catalog
}

/** Solo se pasan al CLI valores que estén en la lista. */
async function checked(provider: AiProvider, choice?: ModelChoice): Promise<ModelChoice | undefined> {
  if (!choice) return undefined
  const model = (await listModels())[provider].find((m) => m.id === choice.model)
  if (!model?.efforts.includes(choice.effort)) throw new Error('Ese modelo o esfuerzo ya no está disponible; elige otro')
  return { model: model.id, effort: choice.effort }
}

export class ChatManager {
  private child: ChildProcess | null = null
  private sessions: Partial<Record<AiProvider, string>> = {}
  private geminiReady = false

  constructor(
    private info: () => McpInfo,
    private bridgeScript: string,
    private emit: (event: ChatEvent) => void
  ) {}

  private async workdir() {
    const dir = join(app.getPath('userData'), 'chat')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    return dir
  }

  stop() {
    const child = this.child
    this.child = null
    if (!child?.pid) return
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], () => {})
    else child.kill()
  }

  reset() {
    this.stop()
    this.sessions = {}
  }

  async send(provider: AiProvider, message: string, context?: string, choice?: ModelChoice) {
    if (this.child) throw new Error('Espera a que termine la respuesta anterior')
    if (context) {
      message = `Conversación previa en este proyecto, que aún no conoces (es contexto, no la respondas):\n<conversacion>\n${context}\n</conversacion>\n\nPetición actual del usuario: ${message}`
    }
    try {
      if (!(await isConnected(provider))) throw new Error('Conecta primero tu cuenta de esta IA')
      const picked = await checked(provider, choice)
      if (provider === 'claude') await this.claude(message, picked)
      else await this.gemini(message, picked)
    } catch (error) {
      this.emit({ type: 'error', text: (error as Error).message })
      this.emit({ type: 'done', text: '' })
    }
  }

  private async claude(message: string, choice?: ModelChoice) {
    const dir = await this.workdir()
    const config = join(dir, 'claude-mcp.json')
    const { url, token } = this.info()
    await chmod(config, 0o600).catch(() => {})
    await writeFile(
      config,
      JSON.stringify({ mcpServers: { hexcut: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } } }),
      { mode: 0o600 }
    )
    const args = [
      '-p',
      '--output-format', 'stream-json',
      '--verbose',
      '--mcp-config', config,
      '--strict-mcp-config',
      '--setting-sources', '',
      '--disable-slash-commands',
      '--tools', '',
      '--allowedTools', 'mcp__hexcut',
      '--append-system-prompt', SYSTEM
    ]
    if (choice) args.push('--model', choice.model, '--effort', choice.effort)
    else if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL)
    if (this.sessions.claude) args.push('--resume', this.sessions.claude)
    this.start(cliPath('claude'), args, dir, message, (event) => {
      if (event.session_id) this.sessions.claude = event.session_id
      if (event.type === 'assistant') {
        for (const block of event.message?.content ?? []) {
          if (block.type === 'text') this.emit({ type: 'text', text: block.text })
          if (block.type === 'tool_use') this.emit({ type: 'tool', text: block.name.replace('mcp__hexcut__', '') })
        }
      }
      if (event.type === 'result' && event.is_error) {
        this.emit({ type: 'error', text: String(event.result ?? event.subtype) })
      }
    }, () => void rm(config, { force: true }))
  }

  private async gemini(message: string, choice?: ModelChoice) {
    const dir = await this.workdir()
    if (!this.geminiReady) {
      // Antigravity guarda los servidores MCP en su configuración de usuario.
      // Instalada, la propia app hace de Node: no hace falta tenerlo en el equipo.
      const launch = app.isPackaged
        ? ['--env', 'ELECTRON_RUN_AS_NODE=1', 'hexcut', '--', process.execPath, this.bridgeScript]
        : ['hexcut', '--', 'node', this.bridgeScript]
      await run(cliPath('gemini'), ['mcp', 'add', ...launch], { cwd: dir })
      this.geminiReady = true
    }
    const first = !this.sessions.gemini
    const args = [
      '-p', first ? `${SYSTEM}\n\nPetición del usuario: ${message}` : message,
      '--output-format', 'stream-json',
      // En Gemini el esfuerzo forma parte del nombre del modelo.
      '--model', choice ? `${choice.model}-${choice.effort}` : GEMINI_MODEL,
      '--sandbox',
      '--settings', JSON.stringify({ permissions: { allow: ['mcp(hexcut/*)'] } })
    ]
    if (first) args.push('--new-project')
    else args.push('--conversation', this.sessions.gemini!)
    let step = -1
    this.start(cliPath('gemini'), args, dir, null, (event) => {
      if (event.conversation_id) this.sessions.gemini = event.conversation_id
      const update = event.step_update
      if (!update) {
        if (event.event === 'result' && event.result?.status && event.result.status !== 'SUCCESS') {
          this.emit({ type: 'error', text: String(event.result.error ?? event.result.status) })
        }
        return
      }
      if (update.text_delta) this.emit({ type: 'text', text: update.text_delta })
      if (update.step_type === 'tool' && update.step_index !== step) {
        step = update.step_index
        // Solo interesan las herramientas del editor, no las lecturas internas de Antigravity.
        const params = update.tool_info?.parameters ?? {}
        const tool = params.ToolName ?? params.toolName
        if (tool) this.emit({ type: 'tool', text: String(tool) })
      }
    })
  }

  private start(
    command: string,
    args: string[],
    cwd: string,
    input: string | null,
    onEvent: (event: any) => void,
    onExit: () => void = () => {}
  ) {
    const env = { ...process.env, HEXCUT_MCP_FILE: join(app.getPath('userData'), 'mcp.json') }
    const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    let errors = ''
    child.stderr.on('data', (data) => (errors = (errors + data).slice(-2000)))
    child.stdin.end(input ?? '')
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (!line.startsWith('{')) return
      try {
        onEvent(JSON.parse(line))
      } catch {
        /* línea incompleta o no JSON */
      }
    })
    const finish = (text?: string) => {
      onExit()
      if (this.child !== child) return
      this.child = null
      if (text) this.emit({ type: 'error', text })
      this.emit({ type: 'done', text: '' })
    }
    const name = basename(command, '.exe')
    child.on('error', (error) => finish(`No se pudo abrir ${name}: ${error.message}`))
    child.on('close', (code) => finish(code ? errors.trim() || `${name} terminó con código ${code}` : undefined))
  }
}
