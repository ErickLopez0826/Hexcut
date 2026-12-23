/**
 * Descarga videos y audios de páginas web con yt-dlp. El componente se baja la primera vez
 * desde sus publicaciones oficiales y se renueva solo: las páginas cambian y las versiones
 * viejas dejan de funcionar.
 *
 * yt-dlp solo descarga. Lo bajado viene de fuera y puede ser una lista disfrazada que apunte a
 * la red o a otros archivos, así que no se le deja usar FFmpeg: unir y convertir se hace aquí,
 * con las mismas restricciones que al importar.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { extname, join, parse } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { WebFormat, WebMediaInfo } from '../shared/ipc.ts'
import { download } from './download.ts'
import { FFMPEG, FFPROBE, LOCAL_ONLY } from './media.ts'

type Report = (fraction: number, step: string) => void

const RELEASE = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest'
const CHECK_EVERY = 7 * 24 * 3600 * 1000
const THUMBNAIL_LIMIT = 3 * 1024 * 1024
const CANCELLED = 'Descarga cancelada'

const root = () => process.env['HEXCUT_YTDLP_DIR'] ?? join(app.getPath('userData'), 'descargador')
const partials = () => join(app.getPath('userData'), 'descargas-parciales')
export const downloadsDir = () => process.env['HEXCUT_DOWNLOAD_DIR'] ?? join(app.getPath('videos'), 'Hexcut')

const exe = () => join(root(), 'yt-dlp.exe')
const stateFile = () => join(root(), 'version.json')

interface Engine {
  tag: string
  checked: number
}

const readState = async (): Promise<Engine | null> => {
  try {
    return JSON.parse(await readFile(stateFile(), 'utf8')) as Engine
  } catch {
    return null
  }
}

/** Instala la última versión publicada. Devuelve true si cambió. */
async function update(report: Report): Promise<boolean> {
  const response = await fetch(RELEASE, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`No se pudo consultar la última versión del descargador (HTTP ${response.status})`)
  const release = (await response.json()) as {
    tag_name: string
    assets: { name: string; size: number; digest?: string; browser_download_url: string }[]
  }
  const asset = release.assets.find((a) => a.name === 'yt-dlp.exe')
  const sha256 = asset?.digest?.replace(/^sha256:/, '')
  if (!asset || !sha256) throw new Error('La publicación del descargador no trae el archivo esperado')
  const current = await readState()
  const changed = current?.tag !== release.tag_name || !existsSync(exe())
  if (changed) {
    await mkdir(root(), { recursive: true })
    const step = `Descargando el componente (${Math.round(asset.size / 1e6)} MB)`
    let received = 0
    report(0, step)
    await download(root(), { file: 'yt-dlp.exe', url: asset.browser_download_url, size: asset.size, sha256 }, (n) =>
      report(Math.min(1, (received += n) / asset.size), step)
    )
  }
  await writeFile(stateFile(), JSON.stringify({ tag: release.tag_name, checked: Date.now() } satisfies Engine))
  return changed
}

async function ensureEngine(report: Report) {
  if (process.platform !== 'win32') throw new Error('Las descargas solo están disponibles en Windows')
  const state = await readState()
  if (!existsSync(exe()) || !state) await update(report)
  // Sin conexión con GitHub se sigue con la que haya.
  else if (Date.now() - state.checked > CHECK_EVERY) await update(report).catch(() => false)
}

/** Solo direcciones web: nada de archivos locales ni de opciones disfrazadas de enlace. */
export function webUrl(text: string): string {
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text.trim()) ? text.trim() : `https://${text.trim()}`)
  } catch {
    throw new Error('Eso no parece un enlace')
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname.includes('.')) {
    throw new Error('Pega un enlace web (http o https)')
  }
  return url.href
}

const commonArgs = () => [
  // La configuración del usuario podría ejecutar programas: no se lee.
  '--ignore-config',
  '--no-playlist',
  '--encoding',
  'utf-8',
  // YouTube exige ejecutar JavaScript: lo hace el propio Electron, como Node.
  '--no-js-runtimes',
  '--js-runtimes',
  `node:${process.execPath}`,
  // A propósito una ruta que no existe: sin FFmpeg no toca lo que descarga.
  '--ffmpeg-location',
  join(root(), 'sin-ffmpeg'),
  '--fixup',
  'never'
]

let current: { child: ChildProcess; cancelled: boolean } | null = null

export function cancelWeb(): void {
  if (!current?.child.pid) return
  current.cancelled = true
  // Con sus procesos hijos (FFmpeg), o seguirían trabajando.
  execFile('taskkill', ['/PID', String(current.child.pid), '/T', '/F'], { windowsHide: true }, () => {})
}

function launch(program: string, args: string[], onLine: (line: string) => void = () => {}): Promise<string> {
  cancelWeb()
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    })
    const task = { child, cancelled: false }
    current = task
    let out = ''
    let errors = ''
    let pending = ''
    child.stdout.setEncoding('utf8').on('data', (data: string) => {
      if (out.length < 20_000_000) out += data
      pending += data
      const lines = pending.split(/\r?\n/)
      pending = lines.pop()!
      lines.forEach(onLine)
    })
    child.stderr.setEncoding('utf8').on('data', (data: string) => (errors = (errors + data).slice(-4000)))
    child.on('error', reject)
    child.on('close', (code) => {
      if (current === task) current = null
      if (task.cancelled) reject(new Error(CANCELLED))
      else if (code === 0) resolve(out)
      else reject(new Error(errors || `El proceso terminó con el código ${code}`))
    })
  })
}

const run = (args: string[], onLine?: (line: string) => void) => launch(exe(), [...commonArgs(), ...args], onLine)

/** Fallos que no se arreglan renovando el componente. */
const KNOWN: [RegExp, string][] = [
  [/Unsupported URL/i, 'Esa página no es compatible con las descargas'],
  [/Private video/i, 'Ese video es privado'],
  [/Sign in to confirm|age[- ]restricted|login required|This video is only available for registered/i, 'La página pide iniciar sesión para ver ese video'],
  [/Video unavailable|has been removed|does not exist/i, 'Ese video no está disponible'],
  [/not available in your country|geo.?restrict/i, 'Ese video no está disponible en tu país'],
  [/getaddrinfo|Unable to connect|timed out|Network is unreachable/i, 'No se pudo conectar. Revisa la conexión'],
  [/spawn .*ffmpeg.*ENOENT/i, 'Falta FFmpeg para unir el video y el audio'],
  [/HTTP Error 404/i, 'Esa página no existe (error 404)'],
  [/HTTP Error 429/i, 'La página ha limitado las descargas por un rato (demasiadas peticiones). Inténtalo más tarde'],
  [/No video formats found|There('s| is) no video/i, 'En ese enlace no hay ningún video ni audio']
]

const explain = (message: string) => {
  const known = KNOWN.find(([pattern]) => pattern.test(message))
  if (known) return known[1]
  const line = message.split(/\r?\n/).find((l) => l.startsWith('ERROR:'))
  return (line ?? message.trim().split(/\r?\n/).at(-1) ?? 'La descarga falló').replace(/^ERROR:\s*(\[[^\]]+\]\s*[^:]*:\s*)?/, '').slice(0, 220)
}

/** Si falla por algo que una versión nueva podría arreglar, se renueva y se reintenta una vez. */
async function withRetry<T>(report: Report, task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch (error) {
    const message = (error as Error).message
    if (message === CANCELLED) throw error
    if (!KNOWN.some(([pattern]) => pattern.test(message)) && (await update(report).catch(() => false))) {
      return task().catch((again: Error) => {
        throw new Error(again.message === CANCELLED ? CANCELLED : explain(again.message))
      })
    }
    throw new Error(explain(message))
  }
}

async function thumbnailData(url: unknown): Promise<string | null> {
  if (typeof url !== 'string' || !url.startsWith('https://')) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || !response.body || !/^image\/(jpe?g|png|webp|gif|avif)/.test(type)) return null
    if (Number(response.headers.get('content-length') ?? 0) > THUMBNAIL_LIMIT) return null
    // El tamaño anunciado puede mentir o faltar: se cuenta según llega.
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length
      // Salir del bucle cancela la descarga.
      if (size > THUMBNAIL_LIMIT) return null
      chunks.push(chunk)
    }
    return `data:${type.split(';')[0]};base64,${Buffer.concat(chunks).toString('base64')}`
  } catch {
    return null
  }
}

interface RawInfo {
  _type?: string
  title?: string
  duration?: number
  uploader?: string
  channel?: string
  extractor_key?: string
  thumbnail?: string
  webpage_url?: string
  is_live?: boolean
  formats?: { vcodec?: string; width?: number; height?: number }[]
}

export async function webInfo(link: string, report: Report): Promise<WebMediaInfo> {
  const url = webUrl(link)
  await ensureEngine(report)
  report(0, 'Consultando el enlace')
  const info = await withRetry(report, async () => JSON.parse(await run(['-J', '--flat-playlist', '--', url])) as RawInfo)
  if (info._type === 'playlist') throw new Error('Ese enlace es una lista o un canal: pega el de un solo video')
  if (info.is_live) throw new Error('No se pueden descargar emisiones en directo')
  // Como "res" en yt-dlp: el lado corto, para que un video vertical de 1080×1920 sea "1080p".
  const sizes = (info.formats ?? [])
    .filter((f) => f.vcodec !== 'none' && f.height)
    .map((f) => Math.min(f.height!, f.width || f.height!))
  return {
    url: info.webpage_url ? webUrl(info.webpage_url) : url,
    title: info.title || 'Sin título',
    duration: info.duration ?? 0,
    uploader: info.channel || info.uploader || '',
    site: info.extractor_key === 'Generic' ? new URL(url).hostname : (info.extractor_key ?? ''),
    thumbnail: await thumbnailData(info.thumbnail),
    heights: [...new Set(sizes)].filter((h) => h >= 144).sort((a, b) => b - a)
  }
}

/** Argumentos según lo pedido: se prefiere H.264 y AAC, que el editor lee sin convertir. */
export function formatArgs(format: WebFormat): string[] {
  // La calidad va en el nombre: otra descarga del mismo video no reutiliza la anterior.
  const name = '%(title).80B%(height& {}p|)s [%(id)s].%(ext)s'
  if (format.kind === 'audio') return ['-f', 'ba/b', '-S', 'acodec:aac', '-o', name]
  const height = Number.isInteger(format.maxHeight) && format.maxHeight! > 0 ? `res:${format.maxHeight}` : 'res'
  return ['-f', 'bv*+ba/b', '-S', `${height},fps,hdr:sdr,vcodec:h264,acodec:aac`, '-o', name]
}

interface Part {
  path: string
  video: boolean
  audio: string | null
}

/** Qué trae cada archivo descargado. Si no es video ni audio de verdad, aquí se rechaza. */
async function inspect(path: string): Promise<Part> {
  const { stdout } = await promisify(execFile)(
    FFPROBE,
    ['-v', 'error', ...LOCAL_ONLY, '-print_format', 'json', '-show_streams', path],
    { maxBuffer: 16 * 1024 * 1024, windowsHide: true }
  ).catch(() => {
    throw new Error('Lo descargado no es un video ni un audio válido')
  })
  const streams = (JSON.parse(stdout) as { streams?: { codec_type: string; codec_name: string }[] }).streams ?? []
  return {
    path,
    video: streams.some((x) => x.codec_type === 'video'),
    audio: streams.find((x) => x.codec_type === 'audio')?.codec_name ?? null
  }
}

/** Deja en `home` un solo archivo a partir de lo descargado. */
async function assemble(files: string[], format: WebFormat, home: string, report: Report): Promise<string> {
  const parts = await Promise.all(files.map(inspect))
  const video = format.kind === 'video' ? parts.find((p) => p.video) : undefined
  const audio = parts.find((p) => p !== video && p.audio) ?? (video?.audio ? video : parts.find((p) => p.audio))
  if (!video && !audio) throw new Error('Lo descargado no es un video ni un audio')

  // Cada parte lleva el número de formato antes de la extensión (".f137"): no va en el nombre.
  const base = parse((video ?? audio)!.path).name.replace(/\.f[^.\]]+$/, '')
  const inputs = video && audio && audio !== video ? [video, audio] : [(video ?? audio)!]
  const source = inputs.flatMap((p) => [...LOCAL_ONLY, '-i', p.path])
  const tracks = video
    ? ['-map', '0:v:0', '-map', inputs.length > 1 ? '1:a:0' : '0:a:0?', '-c', 'copy']
    : ['-map', '0:a:0', '-vn', ...(audio!.audio === 'aac' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'])]
  report(1, video ? 'Uniendo video y audio' : 'Convirtiendo el audio')

  // Casi todo cabe en MP4; lo que no, va en MKV.
  const containers = video ? ['.mp4', '.mkv'] : ['.m4a']
  for (const [i, extension] of containers.entries()) {
    const target = join(home, base + extension)
    if (existsSync(target)) return target
    const temp = join(home, `${base}.parcial${extension}`)
    try {
      await launch(FFMPEG, ['-v', 'error', '-y', ...source, ...tracks, ...(extension === '.mkv' ? [] : ['-movflags', '+faststart']), temp])
      await rename(temp, target)
      return target
    } catch (error) {
      if ((error as Error).message === CANCELLED) throw error
      if (i === containers.length - 1) throw new Error(explain((error as Error).message))
    } finally {
      await rm(temp, { force: true, maxRetries: 5 })
    }
  }
  throw new Error('La descarga no dejó ningún archivo')
}

export async function webDownload(link: string, format: WebFormat, report: Report): Promise<string> {
  const url = webUrl(link)
  await ensureEngine(report)
  const home = downloadsDir()
  // Carpeta vacía para esta descarga: lo que aparezca en ella es lo bajado.
  const work = join(partials(), randomUUID())
  await Promise.all([mkdir(home, { recursive: true }), mkdir(work, { recursive: true })])
  report(0, 'Preparando')
  try {
    const files = await withRetry(report, async () => {
      await run(
        [
          ...formatArgs(format),
          '-P',
          work,
          '--windows-filenames',
          '--match-filters',
          '!is_live',
          '--newline',
          '--progress',
          '--progress-template',
          'download:PROG|%(info.vcodec)s|%(progress._percent_str)s',
          '--',
          url
        ],
        (line) => {
          const [kind, codec, done] = line.split('|')
          if (kind !== 'PROG') return
          const percent = Number.parseFloat(done ?? '')
          if (Number.isFinite(percent)) report(percent / 100, codec === 'none' ? 'Descargando el audio' : 'Descargando el video')
        }
      )
      const found = (await readdir(work)).filter((n) => !['.part', '.ytdl'].includes(extname(n)))
      if (!found.length) throw new Error('La descarga no dejó ningún archivo')
      return found.map((n) => join(work, n))
    })
    return await assemble(files, format, home, report)
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 5 })
  }
}
