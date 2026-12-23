/** Archivos multimedia: análisis, copias compatibles, silencios y el protocolo de lectura. */
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, rm, stat, utimes, rename } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { promisify } from 'node:util'
import { app, protocol } from 'electron'
import { isLocalPath, type Asset } from '../core/model.ts'
import type { SilenceOptions } from '../shared/ipc.ts'

const run = promisify(execFile)
export let FFMPEG = process.env['HEXCUT_FFMPEG'] ?? 'ffmpeg'
export let FFPROBE = process.env['HEXCUT_FFPROBE'] ?? 'ffprobe'

/** Cambia la copia de FFmpeg que se usa (la descargada por la app). */
export function setFfmpeg(ffmpeg: string, ffprobe: string) {
  FFMPEG = ffmpeg
  FFPROBE = ffprobe
}
const CACHE_LIMIT = 10 * 1024 ** 3

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.avif'])
export const MEDIA_EXTENSIONS = [
  'mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'wmv', 'mts',
  'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus',
  'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'avif'
]

/** La interfaz solo puede leer archivos que se hayan importado. */
const allowed = new Map<string, string>()
/** Todo lo que un proyecto ha referenciado, se pueda leer o no: nunca se sobrescribe. */
const sources = new Map<string, string>()
const isAllowed = (path: string) => allowed.has(resolve(path).toLowerCase())

/** Ruta canónica de un archivo multimedia local; rechaza red, URLs y otros tipos de archivo. */
function localPath(path: string): string {
  if (!isLocalPath(path) || !isAbsolute(path)) throw new Error(`Solo se admiten rutas locales absolutas: ${path}`)
  return resolve(path)
}

function localMediaPath(path: string): string {
  const full = localPath(path)
  if (!MEDIA_EXTENSIONS.includes(extname(full).slice(1).toLowerCase())) {
    throw new Error(`Tipo de archivo no admitido: ${basename(full)}`)
  }
  return full
}

export async function allow(path: string): Promise<void> {
  const source = localPath(path)
  sources.set(source.toLowerCase(), source)
  const full = localMediaPath(path)
  if (!(await stat(full)).isFile()) throw new Error(`No es un archivo: ${full}`)
  allowed.set(full.toLowerCase(), full)
}

/** ¿Es el mismo archivo que alguno importado? Compara identidad en disco, no el texto de la ruta. */
export async function isImportedFile(target: string): Promise<boolean> {
  if (sources.has(resolve(target).toLowerCase())) return true
  const identity = (path: string) => stat(path, { bigint: true }).catch(() => null)
  const wanted = await identity(target)
  if (!wanted) return false
  for (const path of sources.values()) {
    const info = await identity(path)
    if (info && info.dev === wanted.dev && info.ino === wanted.ino) return true
  }
  return false
}

export function requireImported(path: string): string {
  if (!isAllowed(path)) throw new Error('El archivo no está importado en el proyecto')
  return resolve(path)
}

/** FFmpeg solo puede leer del disco, aunque el contenido del archivo haga referencia a la red. */
// La lista de formatos excluye los que apuntan a otros archivos (hls, dash, concat…).
export const LOCAL_ONLY = [
  '-protocol_whitelist', 'file,pipe',
  '-format_whitelist',
  'mov,matroska,avi,asf,mpegts,mp3,wav,aac,ogg,flac,image2,png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,gif,apng'
]

export async function probe(path: string): Promise<Omit<Asset, 'id'>> {
  const full = localMediaPath(path)
  const { stdout } = await run(
    FFPROBE,
    ['-v', 'error', ...LOCAL_ONLY, '-print_format', 'json', '-show_format', '-show_streams', full],
    { maxBuffer: 16 * 1024 * 1024 }
  )
  const info = JSON.parse(stdout) as {
    format?: { duration?: string }
    streams?: Array<Record<string, any>>
  }
  const video = info.streams?.find((s) => s['codec_type'] === 'video' && !s['disposition']?.attached_pic)
  const audio = info.streams?.find((s) => s['codec_type'] === 'audio')
  if (!video && !audio) throw new Error(`"${basename(full)}" no es un archivo de video, audio o imagen`)

  const isImage = IMAGE_EXT.has(extname(full).toLowerCase())
  const kind = isImage ? 'image' : video ? 'video' : 'audio'
  const rotation = Number(video?.['side_data_list']?.find((d: any) => d.rotation !== undefined)?.rotation ?? 0)
  const turned = Math.abs(rotation % 180) === 90
  const [num, den] = String(video?.['avg_frame_rate'] ?? '0/1').split('/').map(Number)
  await allow(full)
  return {
    kind,
    name: basename(full),
    path: full,
    duration: isImage ? 0 : Number(info.format?.duration ?? 0),
    width: Number((turned ? video?.['height'] : video?.['width']) ?? 0),
    height: Number((turned ? video?.['width'] : video?.['height']) ?? 0),
    fps: !isImage && num && den ? Math.round((num / den) * 1000) / 1000 : 0,
    hasAudio: !isImage && Boolean(audio)
  }
}

const cacheDir = () => join(app.getPath('userData'), 'cache')

async function trimCache(keep: string) {
  const dir = cacheDir()
  const files = await Promise.all(
    (await readdir(dir)).map(async (name) => ({ path: join(dir, name), info: await stat(join(dir, name)) }))
  )
  let total = files.reduce((sum, f) => sum + f.info.size, 0)
  for (const file of files.sort((a, b) => a.info.mtimeMs - b.info.mtimeMs)) {
    if (total <= CACHE_LIMIT) break
    if (file.path === keep) continue
    await rm(file.path, { force: true })
    total -= file.info.size
  }
}

/** Convierte a H.264 + AAC cuando el original usa un formato que el motor no lee. */
export async function makeCompatible(source: string): Promise<string> {
  const path = requireImported(source)
  const info = await stat(path)
  const key = createHash('sha1').update(`${resolve(path)}|${info.size}|${info.mtimeMs}`).digest('hex').slice(0, 20)
  await mkdir(cacheDir(), { recursive: true })
  const output = join(cacheDir(), `${key}.mp4`)
  try {
    await stat(output)
    await utimes(output, new Date(), new Date())
  } catch {
    const temp = join(cacheDir(), `${key}.parcial.mp4`)
    const convert = (video: string[]) =>
      run(
        FFMPEG,
        ['-y', ...LOCAL_ONLY, '-i', path, ...video, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', temp],
        { maxBuffer: 64 * 1024 * 1024 }
      )
    try {
      await convert(['-c:v', 'h264_nvenc', '-preset', 'p5', '-cq', '19', '-g', '30'])
    } catch {
      await convert(['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '30'])
    }
    await rename(temp, output)
    await trimCache(output)
  }
  await allow(output)
  return output
}

/**
 * Lo que llega de la interfaz y acaba dentro de un filtro de FFmpeg tiene que ser un número:
 * un texto ahí podría encadenar otros filtros que leen archivos o rutas de red.
 */
function bounded(value: unknown, fallback: number, low: number, high: number): number {
  const number = Number(value ?? fallback)
  return Number.isFinite(number) ? Math.min(high, Math.max(low, number)) : fallback
}

export async function detectSilences(source: string, options: SilenceOptions = {}) {
  const path = requireImported(source)
  const threshold = bounded(options.thresholdDb, -35, -90, -5)
  const minimum = bounded(options.minDuration, 0.5, 0.1, 10)
  const { stderr } = await run(
    FFMPEG,
    ['-hide_banner', '-nostats', ...LOCAL_ONLY, '-i', path, '-vn', '-af', `silencedetect=noise=${threshold}dB:d=${minimum}`, '-f', 'null', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  )
  const ranges: { start: number; end: number }[] = []
  let start: number | null = null
  for (const match of stderr.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (match[1] === 'start') start = Math.max(0, Number(match[2]))
    else if (start !== null) {
      ranges.push({ start, end: Number(match[2]) })
      start = null
    }
  }
  if (start !== null) ranges.push({ start, end: Number.MAX_SAFE_INTEGER })
  return ranges
}

/** Instantes (en segundos del archivo) donde cambia la escena. */
export async function detectScenes(source: string, threshold = 0.35): Promise<number[]> {
  const path = requireImported(source)
  const level = bounded(threshold, 0.35, 0.05, 0.95)
  const { stderr } = await run(
    FFMPEG,
    ['-hide_banner', '-nostats', ...LOCAL_ONLY, '-i', path, '-an', '-vf', `select='gt(scene,${level})',showinfo`, '-f', 'null', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  )
  return [...stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]))
}

export const PEAKS_PER_SECOND = 50

/** Amplitud máxima (0..255) de cada 1/50 s del audio, para dibujar la forma de onda. */
export async function audioPeaks(source: string): Promise<Uint8Array> {
  const path = requireImported(source)
  const RATE = 8000
  const bucket = RATE / PEAKS_PER_SECOND
  const peaks: number[] = []
  let max = 0
  let count = 0
  let rest: Buffer = Buffer.alloc(0)
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      FFMPEG,
      ['-v', 'error', ...LOCAL_ONLY, '-i', path, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    )
    child.stdout.on('data', (data: Buffer) => {
      const buffer = rest.length ? Buffer.concat([rest, data]) : data
      const usable = buffer.length - (buffer.length % 2)
      for (let i = 0; i < usable; i += 2) {
        max = Math.max(max, Math.abs(buffer.readInt16LE(i)))
        if (++count === bucket) {
          peaks.push(Math.min(255, max >> 7))
          max = count = 0
        }
      }
      rest = buffer.subarray(usable)
    })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('No se pudo leer el audio'))))
  })
  return Uint8Array.from(peaks)
}

export const hasFfmpeg = () =>
  Promise.all([run(FFMPEG, ['-version']), run(FFPROBE, ['-version'])]).then(() => true, () => false)

export function registerMediaScheme() {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'hexcut-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
  ])
}

export function handleMediaProtocol() {
  protocol.handle('hexcut-media', async (request) => {
    const path = decodeURIComponent(new URL(request.url).pathname.slice(1))
    const headers: Record<string, string> = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length',
      'Accept-Ranges': 'bytes'
    }
    if (!isAllowed(path)) return new Response('No autorizado', { status: 403, headers })
    try {
      const { size } = await stat(path)
      const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '')
      let start = 0
      let end = size - 1
      if (range) {
        if (range[1]) {
          start = Number(range[1])
          if (range[2]) end = Math.min(end, Number(range[2]))
        } else start = Math.max(0, size - Number(range[2]))
        if (start > end) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
        headers['Content-Range'] = `bytes ${start}-${end}/${size}`
      }
      headers['Content-Length'] = String(Math.max(0, end - start + 1))
      const body = size ? (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream) : null
      return new Response(body, { status: range ? 206 : 200, headers })
    } catch {
      return new Response('No encontrado', { status: 404, headers })
    }
  })
}
