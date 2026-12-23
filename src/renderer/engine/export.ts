/** Exportación de video y audio, y capturas para la IA, con el mismo compositor de la vista previa. */
import {
  AudioBufferSource,
  CanvasSource,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  WavOutputFormat,
  WebMOutputFormat,
  canEncodeAudio,
  type StreamTargetChunk
} from 'mediabunny'
import { projectDuration, type Project } from '../../core/model.ts'
import { EXPORT_FORMATS, QUALITIES, outputSize, type ExportFormat, type QualityId } from '../../shared/exportFormats.ts'
import { Mixer, SAMPLE_RATE } from './audio.ts'
import { Compositor } from './compositor.ts'
import type { MediaPool } from './media.ts'

export interface ExportOptions {
  format?: ExportFormat
  /** Lado corto en píxeles. */
  resolution?: number
  /** Por defecto, los del proyecto (15 en GIF). */
  fps?: number
  quality?: QualityId
  /** Solo MP3 y M4A. */
  audioKbps?: number
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

export interface FileSink {
  write(data: Uint8Array, position: number): Promise<void>
}

/** Lo que escribe el navegador. MP3 y GIF salen de un intermedio que convierte el proceso principal. */
function container(format: ExportFormat) {
  if (format === 'mov') return new MovOutputFormat()
  if (format === 'webm') return new WebMOutputFormat()
  if (format === 'wav' || format === 'mp3') return new WavOutputFormat()
  return new Mp4OutputFormat()
}

export async function exportVideo(project: Project, pool: MediaPool, sink: FileSink, options: ExportOptions = {}) {
  const duration = projectDuration(project)
  if (duration <= 0) throw new Error('La línea de tiempo está vacía')
  const { settings } = project
  const format = options.format ?? 'mp4'
  const hasVideo = EXPORT_FORMATS[format].kind === 'video'
  const hasSound = format !== 'gif'
  const { width, height } = outputSize(settings, options.resolution ?? (format === 'gif' ? 480 : Math.min(settings.width, settings.height)))
  const fps = Math.max(1, Math.min(120, Math.round(options.fps ?? (format === 'gif' ? 15 : settings.fps))))
  const totalFrames = Math.max(1, Math.round(duration * fps))

  const compositor = hasVideo ? await Compositor.create(pool) : null
  const mixer = new Mixer(pool)
  const writable = new WritableStream<StreamTargetChunk>({
    write: (chunk) => sink.write(chunk.data, chunk.position)
  })
  const output = new Output({ format: container(format), target: new StreamTarget(writable, { chunked: true }) })

  try {
    let video: CanvasSource | null = null
    if (compositor) {
      await compositor.render(project, 0, width)
      // El intermedio del GIF va con calidad de sobra: la paleta ya pierde bastante.
      const bitsPerPixel = format === 'gif' ? 0.3 : QUALITIES[options.quality ?? 'alta'].bitsPerPixel
      const webm = format === 'webm'
      video = new CanvasSource(compositor.canvas, {
        codec: webm ? 'vp9' : 'avc',
        bitrate: Math.round(width * height * fps * bitsPerPixel),
        keyFrameInterval: 2,
        hardwareAcceleration: webm ? 'no-preference' : 'prefer-hardware'
      })
      output.addVideoTrack(video, { frameRate: fps })
    }

    let audio: AudioBufferSource | null = null
    let audioCodec: 'aac' | 'opus' | 'pcm-s16' | null = null
    if (hasSound) {
      if (format === 'wav' || format === 'mp3') audioCodec = 'pcm-s16'
      else if (format === 'webm') audioCodec = 'opus'
      else {
        const aac = await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SAMPLE_RATE })
        if (!aac && format === 'm4a') throw new Error('Este equipo no puede codificar AAC; exporta en MP3 o WAV')
        audioCodec = aac ? 'aac' : 'opus'
      }
      audio = new AudioBufferSource(
        audioCodec === 'pcm-s16' ? { codec: audioCodec } : { codec: audioCodec, bitrate: format === 'm4a' ? (options.audioKbps ?? 192) * 1000 : 192_000 }
      )
      output.addAudioTrack(audio)
    }
    await output.start()

    const totalSamples = audio ? Math.round((totalFrames / fps) * SAMPLE_RATE) : 0
    let samples = 0
    /** Escribe sonido hasta `until` segundos. */
    const mixUntil = async (until: number) => {
      while (samples < totalSamples && samples / SAMPLE_RATE < until) {
        options.signal?.throwIfAborted()
        const length = Math.min(SAMPLE_RATE, totalSamples - samples)
        const [left, right] = await mixer.render(project, samples / SAMPLE_RATE, length)
        const buffer = new AudioBuffer({ length, sampleRate: SAMPLE_RATE, numberOfChannels: 2 })
        buffer.copyToChannel(left, 0)
        buffer.copyToChannel(right, 1)
        await audio!.add(buffer)
        samples += length
        if (!video) options.onProgress?.(samples / totalSamples)
      }
    }

    if (video) {
      for (let frame = 0; frame < totalFrames; frame++) {
        options.signal?.throwIfAborted()
        const time = frame / fps
        if (frame > 0) await compositor!.render(project, time, width)
        await video.add(time, 1 / fps)
        // El audio va un segundo por delante del video.
        await mixUntil(time + 1)
        if (frame % 5 === 0) options.onProgress?.(frame / totalFrames)
      }
    }
    await mixUntil(Infinity)
    await output.finalize()
    options.onProgress?.(1)
    return {
      format,
      width: video ? width : 0,
      height: video ? height : 0,
      fps: video ? fps : 0,
      duration: totalFrames / fps,
      audioCodec
    }
  } catch (error) {
    await output.cancel().catch(() => {})
    throw error
  } finally {
    await mixer.reset()
    compositor?.destroy()
  }
}

async function toJpegBase64(canvas: OffscreenCanvas): Promise<string> {
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
  const url = await new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.readAsDataURL(blob)
  })
  return url.slice(url.indexOf(',') + 1)
}

/** Capturas en los tiempos dados, juntas en una sola imagen con su marca de tiempo. */
export async function renderSheet(
  project: Project,
  compositor: Compositor,
  times: number[],
  cellWidth: number
): Promise<string> {
  const cellHeight = Math.round((cellWidth * project.settings.height) / project.settings.width)
  const columns = Math.min(times.length, project.settings.width >= project.settings.height ? 3 : 5)
  const sheet = new OffscreenCanvas(cellWidth * columns, cellHeight * Math.ceil(times.length / columns))
  const context = sheet.getContext('2d')!
  for (const [i, time] of times.entries()) {
    await compositor.render(project, time, cellWidth)
    const x = (i % columns) * cellWidth
    const y = Math.floor(i / columns) * cellHeight
    context.drawImage(compositor.canvas, x, y, cellWidth, cellHeight)
    if (times.length > 1) {
      context.fillStyle = 'rgba(0,0,0,.75)'
      context.fillRect(x, y, 72, 24)
      context.fillStyle = '#ffffff'
      context.font = '14px Consolas, monospace'
      context.fillText(`${time.toFixed(2)}s`, x + 6, y + 17)
      context.strokeStyle = '#333333'
      context.strokeRect(x + 0.5, y + 0.5, cellWidth - 1, cellHeight - 1)
    }
  }
  return toJpegBase64(sheet)
}
