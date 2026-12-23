/**
 * FFmpeg no va dentro del instalador. Si el equipo no lo tiene, se descarga de las
 * publicaciones oficiales de la compilación de gyan.dev y se guarda junto a los modelos.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { app } from 'electron'
import { hasFfmpeg, setFfmpeg } from './media.ts'

const run = promisify(execFile)
const RELEASES = 'https://api.github.com/repos/GyanD/codexffmpeg/releases/latest'
const home = () => join(app.getPath('userData'), 'ffmpeg')

/** Usa la copia descargada si el equipo no tiene una propia. */
export async function pickFfmpeg() {
  if (process.env['HEXCUT_FFMPEG'] || (await hasFfmpeg())) return
  const ffmpeg = join(home(), 'ffmpeg.exe')
  if (existsSync(ffmpeg)) setFfmpeg(ffmpeg, join(home(), 'ffprobe.exe'))
}

let installing: Promise<void> | null = null

export function installFfmpeg(progress: (fraction: number) => void): Promise<void> {
  installing ??= download(progress).finally(() => (installing = null))
  return installing
}

async function download(progress: (fraction: number) => void) {
  if (process.platform !== 'win32') throw new Error('Instala FFmpeg con el gestor de paquetes de tu sistema')
  const response = await fetch(RELEASES, { headers: { 'user-agent': 'Hexcut', accept: 'application/vnd.github+json' } })
  if (!response.ok) throw new Error(`No se pudo consultar la descarga de FFmpeg (${response.status})`)
  const release = (await response.json()) as { assets: { name: string; size: number; digest?: string; browser_download_url: string }[] }
  const asset = release.assets.find((a) => a.name.endsWith('-essentials_build.zip'))
  if (!asset?.digest?.startsWith('sha256:')) throw new Error('No se encontró la descarga de FFmpeg')

  const work = join(home(), 'descarga')
  await rm(work, { recursive: true, force: true })
  await mkdir(work, { recursive: true })
  try {
    const zip = join(work, 'ffmpeg.zip')
    const file = await fetch(asset.browser_download_url)
    if (!file.ok || !file.body) throw new Error(`No se pudo descargar FFmpeg (${file.status})`)
    const hash = createHash('sha256')
    let received = 0
    const count = new Transform({
      transform(chunk: Buffer, _, done) {
        hash.update(chunk)
        received += chunk.length
        progress(Math.min(0.95, (received / asset.size) * 0.95))
        done(null, chunk)
      }
    })
    await pipeline(Readable.fromWeb(file.body as never), count, createWriteStream(zip))
    if (`sha256:${hash.digest('hex')}` !== asset.digest) throw new Error('La descarga de FFmpeg llegó dañada; inténtalo de nuevo')

    // El "tar" que trae Windows también abre ZIP.
    const tar = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe')
    await run(tar, ['-xf', zip, '-C', work], { windowsHide: true })
    const folder = (await readdir(work)).find((name) => name.startsWith('ffmpeg-'))
    if (!folder) throw new Error('El paquete de FFmpeg no tiene lo esperado')
    for (const name of ['ffprobe.exe', 'ffmpeg.exe']) await copyFile(join(work, folder, 'bin', name), join(home(), name))
    setFfmpeg(join(home(), 'ffmpeg.exe'), join(home(), 'ffprobe.exe'))
    progress(1)
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 5 })
  }
}
