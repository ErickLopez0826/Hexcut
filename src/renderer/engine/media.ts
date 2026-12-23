/** Lectura de archivos con WebCodecs (Mediabunny). */
import { ALL_FORMATS, AudioBufferSink, Input, UrlSource, VideoSampleSink, type VideoSample } from 'mediabunny'
import type { Asset } from '../../core/model.ts'

export type UrlFor = (path: string) => string

export class MediaPool {
  private inputs = new Map<string, Input>()
  private images = new Map<string, Promise<ImageBitmap>>()

  constructor(readonly urlFor: UrlFor) {}

  private input(asset: Asset): Input {
    const path = asset.proxyPath ?? asset.path
    let input = this.inputs.get(path)
    if (!input) {
      input = new Input({ formats: ALL_FORMATS, source: new UrlSource(this.urlFor(path)) })
      this.inputs.set(path, input)
    }
    return input
  }

  image(asset: Asset): Promise<ImageBitmap> {
    let image = this.images.get(asset.path)
    if (!image) {
      image = fetch(this.urlFor(asset.path))
        .then((r) => r.blob())
        .then((b) => createImageBitmap(b))
      this.images.set(asset.path, image)
    }
    return image
  }

  async videoSink(asset: Asset): Promise<VideoSampleSink | null> {
    const track = await this.input(asset).getPrimaryVideoTrack()
    return track && (await track.canDecode()) ? new VideoSampleSink(track) : null
  }

  async audioSink(asset: Asset): Promise<AudioBufferSink | null> {
    const track = await this.input(asset).getPrimaryAudioTrack()
    return track && (await track.canDecode()) ? new AudioBufferSink(track) : null
  }

  async canDecode(asset: Asset): Promise<boolean> {
    if (asset.kind === 'image') return true
    try {
      if (asset.kind === 'video' && !(await this.videoSink(asset))) return false
      return !asset.hasAudio || Boolean(await this.audioSink(asset))
    } catch {
      return false
    }
  }

  dispose() {
    for (const input of this.inputs.values()) input.dispose()
    this.inputs.clear()
    this.images.clear()
  }
}

/** Fotogramas de un video. Avanzar es barato; saltar hacia atrás reinicia el decodificador. */
export class FrameReader {
  private iterator: AsyncGenerator<VideoSample, void, unknown> | null = null
  private current: VideoSample | null = null
  private next: VideoSample | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private sink: VideoSampleSink) {}

  /** El fotograma que se ve en `time`. No lo cierres: pertenece al lector. */
  get(time: number): Promise<VideoSample | null> {
    const result = this.queue.then(() => this.seek(Math.max(0, time)))
    this.queue = result.catch(() => {})
    return result
  }

  private async pull(): Promise<VideoSample | null> {
    const step = await this.iterator!.next()
    return step.done ? null : step.value
  }

  private async seek(time: number): Promise<VideoSample | null> {
    const current = this.current
    if (!this.iterator || !current || time < current.timestamp - 1e-4 || time > current.timestamp + 1.5) {
      await this.reset()
      this.iterator = this.sink.samples(time)
      this.current = await this.pull()
      if (!this.current) {
        // Más allá del último fotograma: se muestra el último.
        this.current = await this.sink.getSample(Number.MAX_SAFE_INTEGER)
        return this.current
      }
      this.next = await this.pull()
    }
    while (this.next && this.next.timestamp <= time + 1e-4) {
      this.current?.close()
      this.current = this.next
      this.next = await this.pull()
    }
    return this.current
  }

  private async reset() {
    this.current?.close()
    this.next?.close()
    this.current = this.next = null
    await this.iterator?.return()
    this.iterator = null
  }

  close(): Promise<unknown> {
    this.queue = this.queue.then(() => this.reset()).catch(() => {})
    return this.queue
  }
}
