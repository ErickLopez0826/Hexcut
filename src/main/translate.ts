/** Traducción de subtítulos en el propio equipo. Cada modelo se descarga la primera vez. */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, utilityProcess } from 'electron'
import { route } from '../core/translation.ts'
import { download, type Download } from './download.ts'
import manifest from './translate-manifest.json' with { type: 'json' }
import workerPath from './translate-worker.ts?modulePath'

interface Model {
  end: number
  start: number
  prefix?: string
  tokenizer: Download
  encoder: Download
  decoder: Download
}

const root = () => process.env['HEXCUT_TRANSLATE_DIR'] ?? join(app.getPath('userData'), 'traductor')
const models = (from: string, to: string) => route(from, to).map((pair) => (manifest as Record<string, Model>)[pair]!)
const files = (model: Model) => [model.tokenizer, model.encoder, model.decoder]
const missing = (from: string, to: string) => models(from, to).flatMap(files).filter((f) => !existsSync(join(root(), f.file)))

export const translatorStatus = (from: string, to: string) => ({
  downloadBytes: missing(from, to).reduce((n, f) => n + f.size, 0)
})

let queue: Promise<unknown> = Promise.resolve()
const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
  const result = queue.then(task)
  queue = result.catch(() => {})
  return result
}

export function installTranslator(from: string, to: string, onProgress: (fraction: number) => void): Promise<void> {
  return enqueue(async () => {
    const pending = missing(from, to)
    const total = pending.reduce((n, f) => n + f.size, 0) || 1
    let received = 0
    await mkdir(root(), { recursive: true })
    for (const item of pending) await download(root(), item, (n) => onProgress(Math.min(1, (received += n) / total)))
  })
}

function run(input: string, output: string, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const child = utilityProcess.fork(workerPath, [input, output], { stdio: 'pipe', serviceName: 'Hexcut traductor' })
    let errors = ''
    child.stderr?.on('data', (data) => (errors = (errors + data).slice(-600)))
    child.stdout?.on('data', (data) => {
      const last = [...String(data).matchAll(/progress ([\d.]+)/g)].at(-1)
      if (last) onProgress(Number(last[1]))
    })
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`No se pudo traducir${errors ? `: ${errors.trim()}` : ''}`))))
  })
}

export function translate(texts: string[], from: string, to: string, onProgress: (fraction: number) => void): Promise<string[]> {
  if (!Array.isArray(texts) || texts.length > 5000 || texts.some((t) => typeof t !== 'string' || t.length > 2000)) {
    throw new Error('Demasiado texto para traducir de una vez')
  }
  const steps = models(from, to).map((model) => ({
    end: model.end,
    start: model.start,
    prefix: model.prefix,
    tokenizer: join(root(), model.tokenizer.file),
    encoder: join(root(), model.encoder.file),
    decoder: join(root(), model.decoder.file)
  }))
  if (missing(from, to).length) throw new Error('Falta descargar el traductor')
  return enqueue(async () => {
    const base = join(root(), randomUUID())
    try {
      await writeFile(`${base}.entrada.json`, JSON.stringify({ steps, texts }))
      await run(`${base}.entrada.json`, `${base}.salida.json`, onProgress)
      return JSON.parse(await readFile(`${base}.salida.json`, 'utf8')) as string[]
    } finally {
      await Promise.all(['.entrada.json', '.salida.json'].map((ext) => rm(base + ext, { force: true })))
    }
  })
}
