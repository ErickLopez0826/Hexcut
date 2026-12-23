/** Quita el fondo de una imagen en el propio equipo. El modelo se descarga la primera vez. */
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { freemem, totalmem } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app, utilityProcess } from 'electron'
import type { CutoutQuality, CutoutStatus } from '../shared/ipc.ts'
import workerPath from './cutout-worker.ts?modulePath'
import { download, type Download } from './download.ts'
import { FFMPEG, LOCAL_ONLY, allow, requireImported } from './media.ts'

const run = promisify(execFile)
const SIZE = 1024
const GB = 1024 ** 3
/** La red de máxima calidad necesita unos 7 GB mientras trabaja. */
const BEST_MEMORY = 7 * GB

const MODELS: Record<CutoutQuality, Download> = {
  // ISNet (DIS), licencia Apache-2.0.
  fast: {
    file: 'isnet-general-use.onnx',
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx',
    size: 178648008,
    sha256: '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a'
  },
  // BiRefNet lite, licencia MIT.
  best: {
    file: 'birefnet-lite-fp16.onnx',
    url: 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model_fp16.onnx',
    size: 114538221,
    sha256: 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402'
  }
}

const root = () => process.env['HEXCUT_CUTOUT_DIR'] ?? join(app.getPath('userData'), 'quitafondos')

export function cutoutStatus(): CutoutStatus {
  const missing = (quality: CutoutQuality) => (existsSync(join(root(), MODELS[quality].file)) ? 0 : MODELS[quality].size)
  return {
    recommended: totalmem() >= 15 * GB ? 'best' : 'fast',
    downloadBytes: { fast: missing('fast'), best: missing('best') }
  }
}

function infer(model: string, input: string, output: string, quality: CutoutQuality): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(workerPath, [model, input, output, quality], { stdio: 'pipe', serviceName: 'Hexcut quitafondos' })
    let errors = ''
    child.stderr?.on('data', (data) => (errors = (errors + data).slice(-600)))
    child.stdout?.resume()
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`No se pudo quitar el fondo${errors ? `: ${errors.trim()}` : ''}`))
    )
  })
}

let queue: Promise<unknown> = Promise.resolve()

/** Devuelve la ruta de un PNG con el fondo transparente. De una en una: cada una usa mucha memoria. */
export function removeBackground(source: string, quality: CutoutQuality, onProgress: (fraction: number) => void): Promise<string> {
  const task = queue.then(() => cut(source, quality, onProgress))
  queue = task.catch(() => {})
  return task
}

async function cut(source: string, quality: CutoutQuality, onProgress: (fraction: number) => void): Promise<string> {
  const path = requireImported(source)
  if (!Object.hasOwn(MODELS, quality)) throw new Error('Calidad no válida')
  const info = await stat(path)
  const key = createHash('sha1').update(`${path}|${info.size}|${info.mtimeMs}|${quality}`).digest('hex').slice(0, 20)
  const output = join(app.getPath('userData'), 'sin-fondo', `${key}.png`)
  if (!existsSync(output)) {
    if (quality === 'best' && freemem() < BEST_MEMORY) {
      throw new Error(
        `La máxima calidad necesita unos 7 GB de memoria libre y ahora hay ${(freemem() / GB).toFixed(1)}. Cierra programas o usa la calidad rápida.`
      )
    }
    const item = MODELS[quality]
    await mkdir(root(), { recursive: true })
    let received = 0
    const model = await download(root(), item, (n) => onProgress(Math.min(1, (received += n) / item.size)))
    await mkdir(join(app.getPath('userData'), 'sin-fondo'), { recursive: true })
    const base = join(root(), randomUUID())
    const options = { maxBuffer: 16 * 1024 * 1024, windowsHide: true }
    try {
      await run(
        FFMPEG,
        ['-y', ...LOCAL_ONLY, '-i', path, '-vf', `scale=${SIZE}:${SIZE}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', `${base}.rgb`],
        options
      )
      await infer(model, `${base}.rgb`, `${base}.gray`, quality)
      // La máscara vuelve al tamaño original y se combina con la transparencia que ya hubiera.
      await run(
        FFMPEG,
        [
          '-y', ...LOCAL_ONLY, '-i', path,
          '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${SIZE}x${SIZE}`, '-i', `${base}.gray`,
          '-filter_complex',
          '[0:v]format=rgba,split[color][old];[old]alphaextract,split[a][ref];[1:v][ref]scale=w=rw:h=rh:flags=bicubic,format=gray[m];[a][m]blend=all_mode=darken[alpha];[color][alpha]alphamerge',
          '-frames:v', '1', '-update', '1', '-f', 'image2', '-c:v', 'png', `${base}.png`
        ],
        options
      )
      await rename(`${base}.png`, output)
    } finally {
      await Promise.all(['.rgb', '.gray', '.png'].map((ext) => rm(base + ext, { force: true })))
    }
  }
  await allow(output)
  return output
}
