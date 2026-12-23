/** Qué hay en este equipo, para elegir modelos y avisar de lo que no puede hacer. */
import { execFile } from 'node:child_process'
import { cpus, totalmem } from 'node:os'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { SystemInfo } from '../shared/requirements.ts'

const run = promisify(execFile)
const GB = 1024 ** 3

async function nvidia(): Promise<SystemInfo['gpu']> {
  try {
    const { stdout } = await run('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], {
      windowsHide: true,
      timeout: 10_000
    })
    // Con varias gráficas manda la primera, que es la que usa whisper.
    const [name, memory] = stdout.trim().split('\n')[0]!.split(',')
    return { name: name!.trim(), vramGB: Math.round((Number(memory) / 1024) * 10) / 10 || null, nvidia: true }
  } catch {
    return null
  }
}

/** Nombre de una gráfica que no es NVIDIA, tal como la describe el motor de dibujo. */
async function otherGpu(): Promise<SystemInfo['gpu']> {
  try {
    const info = (await app.getGPUInfo('complete')) as { auxAttributes?: { glRenderer?: string } }
    const renderer = info.auxAttributes?.glRenderer ?? ''
    // "ANGLE (AMD, AMD Radeon RX 6600 (0x...) Direct3D11 vs_5_0 ps_5_0, D3D11)"
    const name = (/^ANGLE \([^,]+, (.+?)(?: \(0x| Direct3D|,)/.exec(renderer)?.[1] ?? renderer).trim()
    return name && !/SwiftShader|Basic Render/i.test(name) ? { name, vramGB: null, nvidia: false } : null
  } catch {
    return null
  }
}

let cached: Promise<SystemInfo> | null = null

export function systemInfo(): Promise<SystemInfo> {
  cached ??= (async () => {
    // Para probar cómo se ve en un equipo distinto del de quien desarrolla.
    const fake = process.env['HEXCUT_FAKE_SYSTEM']
    if (fake) return JSON.parse(fake) as SystemInfo
    return {
      ramGB: Math.round((totalmem() / GB) * 10) / 10,
      threads: cpus().length,
      cpu: cpus()[0]?.model.trim() ?? 'Desconocido',
      gpu: (await nvidia()) ?? (await otherGpu())
    }
  })()
  return cached
}
