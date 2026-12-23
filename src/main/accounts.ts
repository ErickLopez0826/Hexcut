/**
 * Qué IA usa Hexcut en este equipo. La app no guarda claves ni cuentas: usa la sesión que
 * cada persona tenga en Claude Code o en Antigravity, y solo recuerda cuáles ha aceptado usar.
 */
import { execFile, spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { AiAccount, AiProvider } from '../shared/ipc.ts'

const run = promisify(execFile)
const PROVIDERS: AiProvider[] = ['claude', 'gemini']
const NAMES: Record<AiProvider, string> = { claude: 'Claude', gemini: 'Gemini' }

/** Instaladores oficiales de cada programa. */
const INSTALL: Record<AiProvider, string> = {
  claude: 'irm https://claude.ai/install.ps1 | iex',
  gemini: 'irm https://antigravity.google/cli/install.ps1 | iex'
}

/**
 * Ruta del programa. Se busca también donde lo dejan sus instaladores: una app abierta antes
 * de instalar no ve el PATH nuevo.
 */
export function cliPath(provider: AiProvider): string {
  if (process.platform !== 'win32') return provider === 'claude' ? 'claude' : 'agy'
  const local = process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local')
  const installed = provider === 'claude' ? join(homedir(), '.local', 'bin', 'claude.exe') : join(local, 'agy', 'bin', 'agy.exe')
  return existsSync(installed) ? installed : provider === 'claude' ? 'claude' : 'agy'
}

const store = () => join(app.getPath('userData'), 'ai.json')

async function accepted(): Promise<Partial<Record<AiProvider, boolean>>> {
  try {
    return JSON.parse(await readFile(store(), 'utf8'))
  } catch {
    return {}
  }
}

async function remember(provider: AiProvider, connected: boolean) {
  const next = { ...(await accepted()), [provider]: connected }
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(store(), JSON.stringify(next))
}

export const isConnected = async (provider: AiProvider) => Boolean((await accepted())[provider])

type Session = Pick<AiAccount, 'installed' | 'signedIn' | 'account'>

async function session(provider: AiProvider): Promise<Session> {
  const exe = cliPath(provider)
  const options = { windowsHide: true, timeout: 30_000 }
  try {
    await run(exe, ['--version'], options)
  } catch {
    return { installed: false, signedIn: false }
  }
  // Antigravity no tiene forma de preguntar por la sesión sin gastar una petición.
  if (provider === 'gemini') return { installed: true, signedIn: null }
  // Sin sesión, "auth status" responde igual pero sale con error.
  const output = await run(exe, ['auth', 'status'], options).then(
    (r) => r.stdout,
    (error: { stdout?: string }) => error.stdout ?? ''
  )
  try {
    const status = JSON.parse(output) as { loggedIn?: boolean; email?: string; subscriptionType?: string }
    return {
      installed: true,
      signedIn: Boolean(status.loggedIn),
      account: status.loggedIn ? (status.email ?? status.subscriptionType) : undefined
    }
  } catch {
    // Una versión que no responda en JSON no debe impedir usarla.
    return { installed: true, signedIn: null }
  }
}

export async function accounts(): Promise<AiAccount[]> {
  const chosen = await accepted()
  return Promise.all(
    PROVIDERS.map(async (provider) => {
      const found = await session(provider)
      return { provider, ...found, connected: Boolean(chosen[provider]) && found.installed && found.signedIn !== false }
    })
  )
}

export async function connect(provider: AiProvider): Promise<AiAccount[]> {
  const found = await session(provider)
  if (!found.installed) throw new Error(`Primero instala ${NAMES[provider]} en este equipo`)
  if (found.signedIn === false) throw new Error(`Todavía no has iniciado sesión en ${NAMES[provider]}`)
  await remember(provider, true)
  return accounts()
}

export async function disconnect(provider: AiProvider): Promise<AiAccount[]> {
  await remember(provider, false)
  return accounts()
}

/** Instalar e iniciar sesión se hacen en una terminal a la vista: la persona ve qué se ejecuta. */
export async function setup(provider: AiProvider, step: 'install' | 'login'): Promise<void> {
  if (!PROVIDERS.includes(provider)) throw new Error('IA desconocida')
  if (process.platform !== 'win32') throw new Error('Instálalo e inicia sesión desde tu terminal')
  const exe = cliPath(provider).replaceAll("'", "''")
  const command =
    step === 'install' ? INSTALL[provider] : provider === 'claude' ? `& '${exe}' auth login` : `& '${exe}' login`
  const done = 'Write-Host; Write-Host "Cuando termine, vuelve a Hexcut." -ForegroundColor Cyan'
  // Codificado en base64 para que ninguna capa intermedia reinterprete las comillas.
  const encoded = Buffer.from(`${command}; ${done}`, 'utf16le').toString('base64')
  spawn('cmd.exe', ['/c', 'start', '""', 'powershell.exe', '-NoExit', '-NoProfile', '-EncodedCommand', encoded], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  }).unref()
}
