/**
 * Divide el sonido de un archivo en voces y lo demás. Si la grabación ya trae pistas aparte
 * (Discord y similares) se usan tal cual, sin pérdida; si no, las separa una red neuronal en
 * el propio equipo.
 */
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app, utilityProcess } from 'electron'
import type { SplitResult } from '../shared/ipc.ts'
import { download, type Download } from './download.ts'
import { FFMPEG, FFPROBE, LOCAL_ONLY, allow, requireImported } from './media.ts'
import workerPath from './separate-worker.ts?modulePath'

const run = promisify(execFile)

/** UVR-MDX-NET Voc FT, de Ultimate Vocal Remover (empaquetado por sherpa-onnx). */
const MODEL: Download = {
  file: 'UVR-MDX-NET-Voc_FT.onnx',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/UVR-MDX-NET-Voc_FT.onnx',
  size: 66762795,
  sha256: 'e411182ce2c53541fefdcc99a8f46f2fe03978eb22038b9497c1d9d95a00fad4'
}

const root = () => process.env['HEXCUT_SEPARATE_DIR'] ?? join(app.getPath('userData'), 'separador')

/**
 * Pistas de una grabación: las de voz (una por persona) y las del resto (el juego). La mezcla
 * completa ("all") no cuenta en ninguno de los dos grupos.
 */
export async function audioTracks(path: string): Promise<{ voices: number[]; others: number[] }> {
  const { stdout } = await run(
    FFPROBE,
    ['-v', 'error', ...LOCAL_ONLY, '-select_streams', 'a', '-show_entries', 'stream_tags', '-print_format', 'json', path],
    { windowsHide: true }
  )
  const streams = (JSON.parse(stdout) as { streams?: { tags?: Record<string, string> }[] }).streams ?? []
  const names = streams.map((s) => Object.values(s.tags ?? {}).join(' ').replace(/[:_-]/g, ' '))
  const voices = names.flatMap((n, i) => (/\b(voice|voz|mic|microphone|micrófono)\b/i.test(n) ? [i] : []))
  const others = names.flatMap((n, i) => (!voices.includes(i) && !/\ball\b/i.test(n) ? [i] : []))
  return voices.length && voices.length < streams.length ? { voices, others } : { voices: [], others: [] }
}

/** Argumentos de FFmpeg para juntar varias pistas en una (`track` -1 = la principal). */
export function mixTracks(tracks: number[], after = 'anull'): string[] {
  if (!tracks.length) return ['-map', '0:a:0', '-af', after]
  const inputs = tracks.map((t) => `[0:a:${t}]`).join('')
  const mix = tracks.length > 1 ? `amix=inputs=${tracks.length}:normalize=0,` : ''
  return ['-filter_complex', `${inputs}${mix}${after}[a]`, '-map', '[a]']
}

const ffmpeg = (args: string[]) =>
  run(FFMPEG, ['-v', 'error', '-y', ...args], { maxBuffer: 16 * 1024 * 1024, windowsHide: true })

function infer(model: string, input: string, voice: string, rest: string, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const child = utilityProcess.fork(workerPath, [model, input, voice, rest, 'dml'], { stdio: 'pipe', serviceName: 'Hexcut separador de voz' })
    let errors = ''
    child.stderr?.on('data', (data) => (errors = (errors + data).slice(-600)))
    child.stdout?.on('data', (data) => {
      const last = [...String(data).matchAll(/progress ([\d.]+)/g)].at(-1)
      if (last) onProgress(Number(last[1]))
    })
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`No se pudo separar la voz${errors ? `: ${errors.trim()}` : ''}`))
    )
  })
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * Separa con la red neuronal las pistas indicadas. Deja la voz y el resto en `<base>.voz.f32`
 * y `<base>.resto.f32` (estéreo, 44,1 kHz, coma flotante). De una en una: usan la gráfica.
 */
export function isolate(path: string, tracks: number[], base: string, onProgress: (fraction: number) => void) {
  const task = queue.then(async () => {
    await mkdir(root(), { recursive: true })
    let received = 0
    const model = await download(root(), MODEL, (n) => onProgress(Math.min(1, (received += n) / MODEL.size)))
    const files = { mix: `${base}.mix.f32`, voice: `${base}.voz.f32`, rest: `${base}.resto.f32` }
    try {
      await ffmpeg([...LOCAL_ONLY, '-i', path, ...mixTracks(tracks, 'aresample=async=1:first_pts=0'), '-ac', '2', '-ar', '44100', '-f', 'f32le', files.mix])
      await infer(model, files.mix, files.voice, files.rest, onProgress)
    } finally {
      await rm(files.mix, { force: true })
    }
    return files
  })
  queue = task.catch(() => {})
  return task
}

export async function splitAudio(source: string, onProgress: (fraction: number) => void): Promise<SplitResult> {
  const path = requireImported(source)
  const info = await stat(path)
  const { voices, others } = await audioTracks(path)
  const method = voices.length && others.length ? 'tracks' : 'ai'
  const labels = method === 'tracks' ? (['Voces', 'Juego'] as const) : (['Voz', 'Fondo'] as const)

  const dir = join(app.getPath('userData'), 'separado')
  const key = createHash('sha1').update(`${path}|${info.size}|${info.mtimeMs}|${method}`).digest('hex').slice(0, 20)
  const outputs = labels.map((label) => join(dir, `${key}-${label.toLowerCase()}.flac`))

  if (!outputs.every((file) => existsSync(file))) {
    await mkdir(dir, { recursive: true })
    const base = join(dir, randomUUID())
    const temps = outputs.map((_, i) => `${base}.${i}.flac`)
    const flac = ['-sample_fmt', 's16', '-c:a', 'flac']
    try {
      if (method === 'tracks') {
        // El limitador evita que varias voces a la vez saturen al sumarse.
        for (const [i, tracks] of [voices, others].entries()) {
          const filter = 'alimiter=level=false:limit=0.98:latency=true,aresample=async=1:first_pts=0'
          await ffmpeg([...LOCAL_ONLY, '-i', path, ...mixTracks(tracks, filter), ...flac, temps[i]!])
          onProgress((i + 1) / 2)
        }
      } else {
        const files = await isolate(path, [], base, onProgress)
        try {
          for (const [i, raw] of [files.voice, files.rest].entries()) {
            await ffmpeg(['-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', raw, ...flac, temps[i]!])
          }
        } finally {
          await Promise.all([files.voice, files.rest].map((file) => rm(file, { force: true })))
        }
      }
      for (const [i, temp] of temps.entries()) await rename(temp, outputs[i]!)
    } finally {
      await Promise.all(temps.map((file) => rm(file, { force: true })))
    }
  }
  await Promise.all(outputs.map(allow))
  return { method, parts: outputs.map((file, i) => ({ path: file, label: labels[i]! })) }
}
