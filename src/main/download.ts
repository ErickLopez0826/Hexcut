/** Descargas de modelos y motores: a un archivo temporal y solo válidas si el hash coincide. */
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export interface Download {
  file: string
  url: string
  size: number
  sha256: string
}

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/** Si ya está y es correcto no vuelve a descargarlo. */
export async function download(dir: string, item: Download, onBytes: (n: number) => void): Promise<string> {
  const target = join(dir, item.file)
  if (existsSync(target) && (await stat(target)).size === item.size && (await sha256(target)) === item.sha256) return target
  const temp = `${target}.parcial`
  const response = await fetch(item.url)
  if (!response.ok || !response.body) throw new Error(`No se pudo descargar ${item.file} (HTTP ${response.status})`)
  const counter = new Transform({
    transform(chunk: Buffer, _, done) {
      onBytes(chunk.length)
      done(null, chunk)
    }
  })
  await pipeline(Readable.fromWeb(response.body as never), counter, createWriteStream(temp))
  if ((await sha256(temp)) !== item.sha256) {
    await rm(temp, { force: true })
    throw new Error(`La descarga de ${item.file} está dañada; inténtalo de nuevo`)
  }
  await rename(temp, target)
  return target
}
