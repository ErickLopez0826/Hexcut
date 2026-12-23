/** Reproducción y búsqueda. El reloj de audio marca el ritmo. */
import { projectDuration, type Project } from '../../core/model.ts'
import { Mixer, SAMPLE_RATE } from './audio.ts'
import type { Compositor } from './compositor.ts'
import type { MediaPool } from './media.ts'

const BLOCK_SECONDS = 0.2
const LOOKAHEAD = 0.6

export interface PlayerState {
  time: number
  playing: boolean
}

export class Player {
  private state: PlayerState = { time: 0, playing: false }
  private listeners = new Set<() => void>()
  private mixer: Mixer | null = null
  private context: AudioContext | null = null
  private sources = new Set<AudioBufferSourceNode>()
  private session = 0
  private rendering = false
  private dirty = false
  private frameListeners = new Set<() => void>()
  /** Ancho en píxeles de la vista previa. */
  private width = 960

  constructor(
    private getProject: () => Project,
    private compositor: Compositor,
    private pool: MediaPool
  ) {}

  getState = (): PlayerState => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** Avisa después de dibujar cada fotograma. */
  onFrame(listener: () => void) {
    this.frameListeners.add(listener)
    return () => void this.frameListeners.delete(listener)
  }

  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  setPreviewWidth(width: number) {
    const max = this.getProject().settings.width
    this.width = Math.max(160, Math.min(max, Math.round(width)))
    this.requestRender()
  }

  seek(time: number) {
    const clamped = Math.max(0, Math.min(time, projectDuration(this.getProject())))
    const wasPlaying = this.state.playing
    if (wasPlaying) this.stopAudio()
    this.set({ time: clamped, playing: false })
    if (wasPlaying) void this.play()
    else this.requestRender()
  }

  /** Vuelve a dibujar; si ya se está dibujando, repite al terminar con el estado más reciente. */
  requestRender() {
    if (this.rendering) {
      this.dirty = true
      return
    }
    this.rendering = true
    void (async () => {
      do {
        this.dirty = false
        try {
          // Con el cabezal al final se muestra el último cuadro, no una pantalla en negro.
          const project = this.getProject()
          const { fps } = project.settings
          const last = Math.max(0, projectDuration(project) - 1 / fps)
          // Al reproducir solo se muestran los fotogramas que tendrá la exportación.
          const time = this.state.playing ? Math.floor(this.state.time * fps + 1e-6) / fps : this.state.time
          await this.compositor.render(project, Math.min(time, last), this.width)
          for (const listener of this.frameListeners) listener()
        } catch (error) {
          console.error('No se pudo dibujar el fotograma', error)
        }
      } while (this.dirty)
      this.rendering = false
    })()
  }

  toggle() {
    if (this.state.playing) this.pause()
    else void this.play()
  }

  async play() {
    if (this.state.playing) return
    const duration = projectDuration(this.getProject())
    if (duration <= 0) return
    const from = this.state.time >= duration - 0.02 ? 0 : this.state.time
    // Se marca antes de esperar: una pausa inmediata debe poder cancelar este arranque.
    const session = ++this.session
    this.set({ playing: true, time: from })
    this.context ??= new AudioContext({ sampleRate: SAMPLE_RATE })
    await this.context.resume()
    if (session !== this.session) return
    // Cada arranque usa su mezclador: uno anterior puede seguir decodificando.
    const mixer = (this.mixer = new Mixer(this.pool))

    const context = this.context
    const frames = Math.round(BLOCK_SECONDS * SAMPLE_RATE)
    let block = 0
    let origin = 0

    const scheduleBlock = async () => {
      const [left, right] = await mixer.render(this.getProject(), from + block * BLOCK_SECONDS, frames)
      if (session !== this.session) return
      const buffer = context.createBuffer(2, frames, SAMPLE_RATE)
      buffer.copyToChannel(left, 0)
      buffer.copyToChannel(right, 1)
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      source.onended = () => this.sources.delete(source)
      this.sources.add(source)
      origin ||= context.currentTime + 0.05
      const when = origin + block * BLOCK_SECONDS
      if (when >= context.currentTime) source.start(when)
      else source.start(0, context.currentTime - when)
      block++
    }

    try {
      await scheduleBlock()
    } catch (error) {
      console.error('No se pudo preparar el audio', error)
      origin = context.currentTime
    }
    if (session !== this.session) return

    let pumping = false
    const tick = () => {
      if (session !== this.session) return
      const elapsed = Math.max(0, context.currentTime - origin)
      const time = from + elapsed
      const end = projectDuration(this.getProject())
      if (time >= end) {
        this.pause()
        this.set({ time: end })
        this.requestRender()
        return
      }
      this.set({ time })
      this.requestRender()
      if (!pumping && origin + block * BLOCK_SECONDS < context.currentTime + LOOKAHEAD) {
        pumping = true
        void (async () => {
          while (session === this.session && origin + block * BLOCK_SECONDS < context.currentTime + LOOKAHEAD) {
            await scheduleBlock()
          }
        })()
          .catch((error) => console.error('Fallo de audio', error))
          .finally(() => (pumping = false))
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  private stopAudio() {
    this.session++
    for (const source of this.sources) source.stop()
    this.sources.clear()
    void this.mixer?.reset()
    this.mixer = null
  }

  pause() {
    if (!this.state.playing) return
    this.stopAudio()
    this.set({ playing: false })
  }
}
