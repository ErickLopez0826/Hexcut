/** Transcripción local con whisper.cpp. Se descarga la primera vez, con hash verificado. */
import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import { mergeRegions, placeWords, toCaptions, type Region } from '../core/captions.ts'
import { computeThreads, resolveSubtitles, usesGpu, type SubtitleChoice, type SubtitleQuality } from '../shared/requirements.ts'
import type { TranscriptSegment, TranscriberStatus } from '../shared/ipc.ts'
import { download } from './download.ts'
import { audioTracks, isolate, mixTracks } from './split.ts'
import { systemInfo } from './system.ts'
import { LOCAL_ONLY, FFMPEG, requireImported } from './media.ts'
import manifest from './whisper-manifest.json' with { type: 'json' }

const run = promisify(execFile)

const root = () => process.env['HEXCUT_WHISPER_DIR'] ?? join(app.getPath('userData'), 'whisper')

/** Motor y modelo que tocan para la calidad pedida en este equipo. */
async function plan(choice: SubtitleChoice = 'auto') {
  if (!['auto', 'fast', 'balanced', 'max'].includes(choice)) throw new Error('Calidad no válida')
  const info = await systemInfo()
  const quality: SubtitleQuality = resolveSubtitles(info, choice)
  const kind = usesGpu(info, quality) ? ('gpu' as const) : ('cpu' as const)
  return {
    quality,
    gpu: kind === 'gpu',
    engine: manifest.engines[kind],
    engineDir: join(root(), `${manifest.version}-${kind}`),
    model: manifest.models[quality],
    threads: computeThreads(info.threads)
  }
}

type Plan = Awaited<ReturnType<typeof plan>>

async function findExe(dir: string, name = 'whisper-cli.exe'): Promise<string | null> {
  if (!existsSync(dir)) return null
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && entry.name.toLowerCase() === name) return join(entry.parentPath, entry.name)
  }
  return null
}

async function state(p: Plan): Promise<TranscriberStatus> {
  const exe = await findExe(p.engineDir)
  const model = existsSync(join(root(), p.model.file))
  const vad = existsSync(join(root(), manifest.vad.file))
  const missing = (exe ? 0 : p.engine.size) + (model ? 0 : p.model.size) + (vad ? 0 : manifest.vad.size)
  return { ready: Boolean(exe) && model && vad, quality: p.quality, gpu: p.gpu, downloadBytes: missing }
}

export const status = async (choice?: SubtitleChoice) => state(await plan(choice))

let installing: Promise<unknown> = Promise.resolve()

/** Las instalaciones van de una en una: comparten carpeta. */
export function install(choice: SubtitleChoice | undefined, onProgress: (fraction: number) => void): Promise<void> {
  const task = installing.then(async () => {
    const p = await plan(choice)
    await mkdir(root(), { recursive: true })
    const total = (await state(p)).downloadBytes || 1
    let received = 0
    const count = (n: number) => onProgress(Math.min(1, (received += n) / total))
    if (!(await findExe(p.engineDir))) {
      const zip = await download(root(), p.engine, count)
      await mkdir(p.engineDir, { recursive: true })
      // El tar de Windows entiende zip; otro tar en el PATH (p. ej. el de Git) no.
      const tar = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe')
      await run(tar, ['-xf', zip, '-C', p.engineDir], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
      await rm(zip, { force: true })
    }
    await download(root(), p.model, count)
    await download(root(), manifest.vad, count)
  })
  installing = task.catch(() => {})
  return task
}

const RATE = 16000
/** Separación entre tramos de voz en el audio recortado, en segundos. */
const GAP = 0.6
/** Por debajo de esta seguridad al detectar el idioma se usa el de la aplicación. */
const SURE = 0.6
const FALLBACK_LANGUAGE = 'es'

/** Cabecera WAV para audio mono de 16 bits. */
function wav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(RATE, 24)
  header.writeUInt32LE(RATE * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

/** Audio mono a 16 kHz, sin cabecera. `tracks` vacío = la pista principal. */
async function extract(path: string, tracks: number[], target: string): Promise<Buffer> {
  await run(
    FFMPEG,
    ['-y', ...LOCAL_ONLY, '-i', path, ...mixTracks(tracks), '-ar', String(RATE), '-ac', '1', '-f', 's16le', target],
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true }
  )
  return readFile(target)
}

/**
 * whisper no abre rutas con tildes o eñes (un usuario "José" bastaba para que fallara), así
 * que trabaja dentro de su carpeta y recibe rutas relativas.
 */
const local = (path: string) => relative(root(), path)

/** Tramos donde habla alguien, según el detector de voz Silero. */
async function speech(engine: Engine, pcm: Buffer, base: string, tuning: string[] = []): Promise<Region[]> {
  const exe = await findExe(engine.dir, 'whisper-vad-speech-segments.exe')
  const duration = pcm.length / 2 / RATE
  if (!exe) return mergeRegions([{ start: 0, end: duration }], duration)
  await writeFile(`${base}.voz.wav`, wav(pcm))
  const { stdout } = await run(exe, ['-f', local(`${base}.voz.wav`), '-vm', manifest.vad.file, ...tuning], {
    cwd: root(),
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true
  })
  // Los tiempos vienen en centésimas de segundo.
  const found = [...stdout.matchAll(/start = ([\d.]+), end = ([\d.]+)/g)].map((m) => ({
    start: Number(m[1]) / 100,
    end: Number(m[2]) / 100
  }))
  return mergeRegions(found, duration)
}

/** Junta los tramos con voz, con un respiro entre ellos, y anota dónde quedó cada uno. */
function joinRegions(pcm: Buffer, regions: Region[]): Buffer {
  const gap = Buffer.alloc(Math.round(GAP * RATE) * 2)
  const parts: Buffer[] = []
  let samples = 0
  for (const region of regions) {
    const piece = pcm.subarray(Math.floor(region.start * RATE) * 2, Math.floor(region.end * RATE) * 2)
    region.at = samples / RATE
    parts.push(piece, gap)
    samples += (piece.length + gap.length) / 2
  }
  return Buffer.concat(parts)
}

interface Engine {
  exe: string
  dir: string
  model: string
  threads: number
  gpu: boolean
}

function launch(exe: string, args: string[], onProgress: (fraction: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { windowsHide: true, cwd: root() })
    let log = ''
    child.stdout.resume()
    child.stderr.on('data', (data: Buffer) => {
      log = (log + data).slice(-4000)
      const match = /progress\s*=\s*(\d+)%/.exec(String(data))
      if (match) onProgress(Number(match[1]) / 100)
    })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(log) : reject(new Error(`whisper falló (${code}): ${log.slice(-600)}`))))
  })
}

/** Si la tarjeta gráfica no puede (poca memoria, controlador antiguo), sigue en el procesador. */
async function whisper(engine: Engine, args: string[], onProgress: (fraction: number) => void): Promise<string> {
  const full = ['-m', engine.model, '-t', String(engine.threads), ...args]
  if (!engine.gpu) return launch(engine.exe, full, onProgress)
  return launch(engine.exe, full, onProgress).catch(() => {
    engine.gpu = false
    return launch(engine.exe, [...full, '-ng'], onProgress)
  })
}

/** De un audio a subtítulos: localiza la voz, iguala el volumen y la transcribe. */
async function listen(
  engine: Engine,
  pcm: Buffer,
  regions: Region[],
  language: string,
  fallback: string,
  base: string,
  onProgress: (fraction: number) => void
): Promise<TranscriptSegment[]> {
  if (!regions.length) return []
  await writeFile(`${base}.wav`, wav(joinRegions(pcm, regions)))
  // El volumen se iguala: las voces bajas se entienden mucho peor.
  await run(
    FFMPEG,
    ['-y', ...LOCAL_ONLY, '-i', `${base}.wav`, '-af', 'loudnorm=I=-16:TP=-1.5', '-ar', String(RATE), '-c:a', 'pcm_s16le', `${base}.final.wav`],
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true }
  )
  let spoken = language
  if (spoken === 'auto') {
    const log = await whisper(engine, ['-f', local(`${base}.final.wav`), '-l', 'auto', '-dl'], () => {})
    const found = /auto-detected language:\s*([a-z]{2,3})\s*\(p = ([\d.]+)/.exec(log)
    spoken = found && Number(found[2]) >= SURE ? found[1]! : fallback
  }
  // Una palabra por línea: los subtítulos se componen después, ya en su tiempo real.
  await whisper(
    engine,
    ['-f', local(`${base}.final.wav`), '-l', spoken, '-oj', '-of', local(base), '-ml', '1', '-sow', '-mc', '0', '-sns', '-pp'],
    onProgress
  )
  const output = JSON.parse(await readFile(`${base}.json`, 'utf8')) as {
    transcription: { offsets: { from: number; to: number }; text: string }[]
  }
  const words = output.transcription.map((s) => ({ start: s.offsets.from / 1000, end: s.offsets.to / 1000, text: s.text }))
  return toCaptions(placeWords(words, regions))
}

/**
 * Las voces del juego suenan filtradas y entrecortadas: con la sensibilidad normal el detector
 * se las salta casi todas.
 */
const GAME_VOICES = ['-vt', '0.25', '-vp', '200', '-vsd', '500']

/** Lo que dice el juego: su pista tiene música y efectos, así que antes se aísla la voz. */
async function gameSpeech(
  engine: Engine,
  path: string,
  tracks: number[],
  base: string,
  onProgress: (fraction: number) => void
): Promise<TranscriptSegment[]> {
  const files = await isolate(path, tracks, base, onProgress)
  try {
    await run(
      FFMPEG,
      ['-y', '-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', files.voice, '-ar', String(RATE), '-ac', '1', '-f', 's16le', `${base}.pcm`],
      { maxBuffer: 64 * 1024 * 1024, windowsHide: true }
    )
    const pcm = await readFile(`${base}.pcm`)
    return await listen(engine, pcm, await speech(engine, pcm, base, GAME_VOICES), 'auto', 'en', base, onProgress)
  } finally {
    await Promise.all([files.voice, files.rest].map((file) => rm(file, { force: true })))
  }
}

export async function transcribe(
  source: string,
  language = 'auto',
  onProgress: (fraction: number) => void = () => {},
  includeGame = false,
  choice: SubtitleChoice = 'auto'
): Promise<TranscriptSegment[]> {
  const path = requireImported(source)
  if (!/^(auto|[a-z]{2})$/.test(language)) throw new Error('Idioma no válido: usa "auto", "es", "en"…')
  const p = await plan(choice)
  const exe = await findExe(p.engineDir)
  if (!exe || !existsSync(join(root(), p.model.file)) || !existsSync(join(root(), manifest.vad.file))) {
    throw new Error('Falta instalar el motor de subtítulos')
  }

  const info = await stat(path)
  const game = includeGame === true
  // "v2": los resultados guardados con el método anterior no sirven.
  const key = createHash('sha1').update(`v2|${path}|${info.size}|${info.mtimeMs}|${language}|${p.model.file}${game ? '|juego' : ''}`).digest('hex')
  const cache = join(root(), 'cache', `${key}.json`)
  if (existsSync(cache)) return JSON.parse(await readFile(cache, 'utf8')) as TranscriptSegment[]

  await mkdir(join(root(), 'cache'), { recursive: true })
  const base = join(root(), 'cache', randomUUID())
  const temps = ['.pcm', '.voz.wav', '.wav', '.final.wav', '.json'].map((ext) => base + ext)
  try {
    const { voices, others } = await audioTracks(path)
    const engine: Engine = { exe, dir: p.engineDir, model: p.model.file, threads: p.threads, gpu: p.gpu }
    let pcm = await extract(path, voices, `${base}.pcm`)
    let regions = await speech(engine, pcm, base)
    // Pistas de voz mudas (nadie más en la llamada): se escucha la mezcla.
    if (!regions.length && voices.length) {
      pcm = await extract(path, [], `${base}.pcm`)
      regions = await speech(engine, pcm, base)
    }
    let segments = await listen(engine, pcm, regions, language, FALLBACK_LANGUAGE, base, onProgress)
    if (game && others.length) {
      // Si coinciden, mandan las personas: en pantalla solo cabe un subtítulo a la vez.
      const spoken = await gameSpeech(engine, path, others, base, onProgress)
      const free = spoken.filter((g) => !segments.some((s) => g.start < s.end && g.end > s.start))
      segments = [...segments, ...free].sort((a, b) => a.start - b.start)
    }
    await writeFile(cache, JSON.stringify(segments))
    return segments
  } finally {
    await Promise.all(temps.map((file) => rm(file, { force: true })))
  }
}
