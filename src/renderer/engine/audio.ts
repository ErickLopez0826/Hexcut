/** Mezclador único: la reproducción y la exportación producen exactamente el mismo audio. */
import type { AudioBufferSink, WrappedAudioBuffer } from 'mediabunny'
import { audibleClips, audioGain, loudnessGain, softLimit, sourceTime } from '../../core/evaluate.ts'
import { clipEnd, type Clip, type Project } from '../../core/model.ts'
import type { MediaPool } from './media.ts'

export const SAMPLE_RATE = 48000

class ClipStream {
  private chunks: WrappedAudioBuffer[] = []
  private iterator: AsyncGenerator<WrappedAudioBuffer, void, unknown> | null = null
  private done = false

  constructor(private sink: AudioBufferSink) {}

  /** Asegura que haya audio decodificado para [from, to] del archivo original. */
  async fill(from: number, to: number): Promise<WrappedAudioBuffer[]> {
    const first = this.chunks[0]
    const last = this.chunks.at(-1)
    if (!this.iterator || (first && from < first.timestamp - 0.05) || (last && from > last.timestamp + 3)) {
      await this.close()
      this.iterator = this.sink.buffers(Math.max(0, from))
    }
    while (!this.done) {
      const tail = this.chunks.at(-1)
      if (tail && tail.timestamp + tail.duration >= to) break
      const step = await this.iterator!.next()
      if (step.done) this.done = true
      else this.chunks.push(step.value)
    }
    while (this.chunks.length > 1 && this.chunks[0]!.timestamp + this.chunks[0]!.duration < from) this.chunks.shift()
    return this.chunks
  }

  async close() {
    await this.iterator?.return()
    this.iterator = null
    this.chunks = []
    this.done = false
  }
}

export class Mixer {
  private streams = new Map<string, ClipStream | null>()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private pool: MediaPool) {}

  /** Las operaciones van en cola: cerrar no puede cruzarse con una mezcla a medias. */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task)
    this.queue = result.catch(() => {})
    return result
  }

  /** Mezcla `frames` muestras estéreo empezando en `from` (segundos de la línea de tiempo). */
  render(project: Project, from: number, frames: number): Promise<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]> {
    return this.enqueue(() => this.blend(project, from, frames))
  }

  private async blend(project: Project, from: number, frames: number): Promise<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]> {
    const left = new Float32Array(frames)
    const right = new Float32Array(frames)
    const to = from + frames / SAMPLE_RATE
    const used = new Set<string>()
    for (const clip of audibleClips(project, from, to)) used.add(await this.mix(project, clip, from, left, right))
    // Los clips que ya no suenan sueltan su decodificador.
    for (const [key, stream] of this.streams) {
      if (used.has(key)) continue
      await stream?.close()
      this.streams.delete(key)
    }
    const master = loudnessGain(project.settings.volume)
    const finish = (sample: number) => Math.max(-1, Math.min(1, master > 1 ? softLimit(sample * master) : sample * master))
    for (let i = 0; i < frames; i++) {
      left[i] = finish(left[i]!)
      right[i] = finish(right[i]!)
    }
    return [left, right]
  }

  private async mix(project: Project, clip: Clip, from: number, left: Float32Array, right: Float32Array): Promise<string> {
    const asset = project.assets.find((a) => a.id === clip.assetId)!
    const key = `${clip.id}:${asset.proxyPath ?? asset.path}`
    let stream = this.streams.get(key)
    if (stream === undefined) {
      const sink = await this.pool.audioSink(asset)
      stream = sink ? new ClipStream(sink) : null
      this.streams.set(key, stream)
    }
    if (!stream) return key

    const startIndex = Math.max(0, Math.ceil((clip.start - from) * SAMPLE_RATE))
    const endIndex = Math.min(left.length, Math.floor((clipEnd(clip) - from) * SAMPLE_RATE))
    if (endIndex <= startIndex) return key
    const timeAt = (i: number) => from + i / SAMPLE_RATE
    const chunks = await stream.fill(sourceTime(clip, timeAt(startIndex)), sourceTime(clip, timeAt(endIndex)) + 0.05)
    if (!chunks.length) return key

    const BLOCK = 128
    let c = 0
    for (let block = startIndex; block < endIndex; block += BLOCK) {
      const blockEnd = Math.min(endIndex, block + BLOCK)
      const g0 = audioGain(clip, timeAt(block) - clip.start)
      const g1 = audioGain(clip, Math.min(clip.duration, timeAt(blockEnd) - clip.start))
      for (let i = block; i < blockEnd; i++) {
        const t = sourceTime(clip, timeAt(i))
        while (c < chunks.length - 1 && t >= chunks[c]!.timestamp + chunks[c]!.duration) c++
        const chunk = chunks[c]!
        const buffer = chunk.buffer
        const position = (t - chunk.timestamp) * buffer.sampleRate
        if (position < 0 || position >= buffer.length) continue
        const i0 = Math.floor(position)
        const i1 = Math.min(buffer.length - 1, i0 + 1)
        const frac = position - i0
        const gain = g0 + ((g1 - g0) * (i - block)) / (blockEnd - block)
        const l = buffer.getChannelData(0)
        const r = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : l
        left[i]! += (l[i0]! + (l[i1]! - l[i0]!) * frac) * gain
        right[i]! += (r[i0]! + (r[i1]! - r[i0]!) * frac) * gain
      }
    }
    return key
  }

  reset(): Promise<void> {
    return this.enqueue(async () => {
      for (const stream of this.streams.values()) await stream?.close()
      this.streams.clear()
    })
  }
}
