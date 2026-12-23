/** Dibuja un instante del proyecto. Lo usan la vista previa, la exportación y la IA. */
import {
  BlurFilter,
  CanvasSource,
  Container,
  FillGradient,
  Graphics,
  Rectangle,
  Sprite,
  Text,
  TextStyle,
  Texture,
  autoDetectRenderer,
  type Filter,
  type Renderer
} from 'pixi.js'
import { motionAt, type Motion } from '../../core/catalog/animations.ts'
import { GL_PREFIX } from '../../core/catalog/transitions.ts'
import { clipValue, layersAt, sourceTime, type Layer } from '../../core/evaluate.ts'
import type { Clip, Project } from '../../core/model.ts'
import { createEffect, type EffectInstance } from './effects.ts'
import { GlKit } from './gl.ts'
import { FrameReader, type MediaPool } from './media.ts'
import { createClipFilter, needsFilter, updateClipFilter } from './shaders.ts'

export interface Box {
  clipId: string
  /** Centro y tamaño en coordenadas del proyecto, antes de girar. */
  x: number
  y: number
  width: number
  height: number
  rotation: number
}

/**
 * Clips cuyo decodificador y textura se conservan además de los visibles. Sin límite,
 * un video con cientos de cortes agota la memoria y los decodificadores de la GPU.
 */
const KEEP_MEDIA = 4

/** La parte del texto que ya se ha escrito, por letras o por palabras. */
function revealed(content: string, fraction: number, byWords: boolean): string {
  if (fraction >= 1) return content
  if (!byWords) return [...content].slice(0, Math.floor([...content].length * fraction)).join('')
  const parts = content.split(/(\s+)/)
  const words = Math.ceil(((parts.length + 1) / 2) * fraction)
  return parts.slice(0, Math.max(0, words * 2 - 1)).join('')
}

interface Node {
  root: Container
  mask: Graphics
  content: Container
  media?: {
    canvas: OffscreenCanvas
    context: OffscreenCanvasRenderingContext2D
    source: CanvasSource
    texture: Texture
    sprite: Sprite
    backdrop: Sprite | null
    reader: FrameReader | null
    assetKey: string
    ready: boolean
  }
  text?: { view: Text; box: Graphics; key: string; shown: string; content: string; width: number; height: number }
  filter?: Filter
  /** Efectos del clip, en orden; se recrean solo si cambia la lista. */
  effects?: { key: string; list: { instance: EffectInstance; amount: number }[] }
}

/** Resultado ya mezclado de una transición, que sustituye a todo lo que tiene debajo. */
interface Composite {
  canvas: OffscreenCanvas
  context: OffscreenCanvasRenderingContext2D
  source: CanvasSource
  sprite: Sprite
}

export class Compositor {
  private renderer!: Renderer
  private stage = new Container()
  private nodes = new Map<string, Node>()
  private queue: Promise<unknown> = Promise.resolve()
  /** Ids con recursos abiertos, del usado hace menos al más antiguo. */
  private recent: string[] = []
  private kit: GlKit | null = null
  private composites: Composite[] = []

  private constructor(private pool: MediaPool) {}

  static async create(pool: MediaPool, canvas?: HTMLCanvasElement | OffscreenCanvas): Promise<Compositor> {
    const compositor = new Compositor(pool)
    compositor.renderer = await autoDetectRenderer({
      preference: 'webgl',
      canvas: canvas as HTMLCanvasElement | undefined,
      width: 16,
      height: 16,
      antialias: true,
      preserveDrawingBuffer: true
    })
    return compositor
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.canvas as HTMLCanvasElement
  }

  private shown: Box[] = []

  /** Cajas de lo dibujado en el último fotograma, de fondo a frente. */
  get boxes(): readonly Box[] {
    return this.shown
  }

  /** `width` es el ancho de salida en píxeles; el alto sigue la proporción del proyecto. */
  render(project: Project, time: number, width: number): Promise<void> {
    const task = this.queue.then(() => this.draw(project, time, width))
    this.queue = task.catch(() => {})
    return task
  }

  private async draw(project: Project, time: number, width: number) {
    const { settings } = project
    const scale = width / settings.width
    const w = Math.max(2, Math.round(width / 2) * 2)
    const h = Math.max(2, Math.round((settings.height * scale) / 2) * 2)
    const layers = layersAt(project, time)

    // Primero se decodifica todo; después se dibuja de una vez.
    await Promise.all(layers.map((l) => this.prepare(project, l, Math.max(w, h))))

    if (this.renderer.width !== w || this.renderer.height !== h) this.renderer.resize(w, h)
    this.stage.scale.set(w / settings.width, h / settings.height)
    this.stage.removeChildren()
    this.renderer.background.color = settings.background
    const shown: Box[] = []
    for (const { transition } of layers) {
      if (transition?.type.startsWith(GL_PREFIX)) await (this.kit ??= new GlKit()).prepare(transition.type.slice(GL_PREFIX.length))
    }
    let mixed = 0
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i]!
      const node = this.nodes.get(layer.clip.id)
      if (!node) continue
      this.place(project, layer, node, w / settings.width)
      const transition = layer.transition
      if (transition?.type.startsWith(GL_PREFIX)) {
        // El clip que sale (si lo hay) va justo antes que el que entra.
        const next = transition.role === 'out' ? layers[i + 1] : layer
        const incoming = next && this.nodes.get(next.clip.id)
        if (next && incoming) {
          if (next !== layer) {
            this.place(project, next, incoming, w / settings.width)
            i++
          }
          this.mix(project, next !== layer ? node : null, incoming, transition.type.slice(GL_PREFIX.length), transition.progress, mixed++)
          this.addBox(shown, next, incoming)
          continue
        }
      }
      this.stage.addChild(node.root)
      this.addBox(shown, layer, node)
    }
    this.shown = shown
    this.renderer.render(this.stage)
    this.release(layers.map((l) => l.clip.id))
    this.collect(project)
  }

  private addBox(shown: Box[], layer: Layer, node: Node) {
      if (layer.transition?.role === 'out' || !node.content.visible) return
      const bounds = this.contentSize(node)
      if (bounds) {
        const scale = node.content.scale.x
        shown.push({
          clipId: layer.clip.id,
          x: node.content.x,
          y: node.content.y,
          width: bounds.width * scale,
          height: bounds.height * scale,
          rotation: node.content.rotation
        })
      }
  }

  /**
   * Las transiciones de gl-transitions necesitan las dos imágenes completas:
   * se dibuja lo acumulado con el clip que sale y con el que entra, se mezclan
   * y el resultado pasa a ser la base de las capas siguientes.
   */
  private mix(project: Project, outgoing: Node | null, incoming: Node, name: string, progress: number, index: number) {
    this.kit ??= new GlKit()
    const { width, height } = this.renderer
    for (const [slot, node] of [outgoing, incoming].entries()) {
      if (node) this.stage.addChild(node.root)
      this.renderer.render(this.stage)
      this.kit.upload(slot as 0 | 1, this.canvas)
      if (node) this.stage.removeChild(node.root)
    }
    this.kit.transition(name, progress, width, height)

    let composite = this.composites[index]
    if (!composite) {
      const canvas = new OffscreenCanvas(width, height)
      const source = new CanvasSource({ resource: canvas })
      composite = { canvas, context: canvas.getContext('2d')!, source, sprite: new Sprite(new Texture({ source, dynamic: true })) }
      this.composites[index] = composite
    }
    if (composite.canvas.width !== width || composite.canvas.height !== height) composite.source.resize(width, height)
    composite.context.drawImage(this.kit.canvas, 0, 0)
    composite.source.update()
    composite.sprite.texture.frame.width = width
    composite.sprite.texture.frame.height = height
    composite.sprite.texture.update()
    composite.sprite.setSize(project.settings.width, project.settings.height)
    this.stage.removeChildren()
    this.stage.addChild(composite.sprite)
  }

  private contentSize(node: Node): { width: number; height: number } | null {
    if (node.text) return { width: node.text.width, height: node.text.height }
    const sprite = node.media?.sprite
    return sprite ? { width: sprite.width, height: sprite.height } : null
  }

  private node(id: string): Node {
    let node = this.nodes.get(id)
    if (!node) {
      const root = new Container()
      const content = new Container()
      const mask = new Graphics()
      root.addChild(content, mask)
      node = { root, content, mask }
      this.nodes.set(id, node)
    }
    return node
  }

  private async prepare(project: Project, layer: Layer, outputSize: number) {
    const { clip } = layer
    if (clip.kind === 'audio') return
    const node = this.node(clip.id)
    if (clip.kind === 'text') {
      const t = clip.text!
      // Sin esperar, la primera imagen saldría con otra fuente.
      await document.fonts.load(`${t.italic ? 'italic ' : ''}${t.bold ? 700 : 400} 40px "${t.fontFamily}"`, t.content).catch(() => {})
      return
    }
    const asset = project.assets.find((a) => a.id === clip.assetId)
    if (!asset) return
    const assetKey = asset.proxyPath ?? asset.path
    if (node.media && node.media.assetKey !== assetKey) this.destroyMedia(node)
    if (!node.media) {
      const canvas = new OffscreenCanvas(2, 2)
      const source = new CanvasSource({ resource: canvas })
      const texture = new Texture({ source, frame: new Rectangle(0, 0, 2, 2), dynamic: true })
      const sprite = new Sprite(texture)
      sprite.anchor.set(0.5)
      node.content.addChild(sprite)
      const sink = clip.kind === 'video' ? await this.pool.videoSink(asset) : null
      node.media = {
        canvas,
        context: canvas.getContext('2d')!,
        source,
        texture,
        sprite,
        backdrop: null,
        reader: sink ? new FrameReader(sink) : null,
        assetKey,
        ready: false
      }
    }
    const media = node.media
    const limit = Math.min(4096, outputSize * Math.max(1, clipValue(clip, 'scale', layer.local)))
    const paint = (sw: number, sh: number, draw: (w: number, h: number) => void) => {
      const k = Math.min(1, limit / Math.max(sw, sh))
      const w = Math.max(2, Math.round(sw * k))
      const h = Math.max(2, Math.round(sh * k))
      if (media.canvas.width !== w || media.canvas.height !== h) {
        media.source.resize(w, h)
      }
      media.context.clearRect(0, 0, w, h)
      draw(w, h)
      media.source.update()
      media.ready = true
    }
    if (clip.kind === 'image') {
      const image = await this.pool.image(asset)
      paint(image.width, image.height, (w, h) => media.context.drawImage(image, 0, 0, w, h))
    } else {
      const wanted = Math.min(sourceTime(clip, clip.start + layer.local), Math.max(0, asset.duration - 0.001))
      const sample = await media.reader?.get(wanted)
      if (sample) paint(sample.displayWidth, sample.displayHeight, (w, h) => sample.draw(media.context, 0, 0, w, h))
    }
  }

  /** `k` son los píxeles de salida por píxel del proyecto. */
  private place(project: Project, layer: Layer, node: Node, k: number) {
    const { clip, local } = layer
    const { width: W, height: H } = project.settings
    const motion = motionAt(clip.animation, local, clip.duration)
    for (const effect of this.effects(clip, node)) {
      const shake = effect.instance.motion?.({ amount: effect.amount, time: local })
      if (!shake) continue
      motion.dx += shake.dx
      motion.dy += shake.dy
      motion.scale *= shake.scale
    }
    const x = W / 2 + (clipValue(clip, 'x', local) + motion.dx) * W
    const y = H / 2 + (clipValue(clip, 'y', local) + motion.dy) * H
    const scale = clipValue(clip, 'scale', local) * motion.scale

    node.content.position.set(x, y)
    node.content.rotation = ((clipValue(clip, 'rotation', local) + motion.rotation) * Math.PI) / 180
    node.content.alpha = clipValue(clip, 'opacity', local) * motion.opacity

    if (clip.kind === 'text') this.placeText(project, clip, node, motion)
    else if (node.media) this.placeMedia(project, clip, node, k)
    node.content.scale.set(scale)

    const filters: Filter[] = []
    if (needsFilter(clip)) {
      node.filter ??= createClipFilter()
      updateClipFilter(node.filter, clip)
      filters.push(node.filter)
    }
    const size = this.contentSize(node)
    for (const { instance, amount } of node.effects?.list ?? []) {
      if (!instance.filter || !size) continue
      instance.update?.({ amount, time: local, width: size.width * scale * k, height: size.height * scale * k, k: k })
      filters.push(instance.filter)
    }
    node.content.filters = filters

    this.applyTransition(project, layer, node)
  }

  private effects(clip: Clip, node: Node) {
    const key = clip.effects.map((e) => e.type).join()
    if (node.effects?.key !== key) {
      for (const { instance } of node.effects?.list ?? []) instance.filter?.destroy()
      node.effects = { key, list: clip.effects.map((e) => ({ instance: createEffect(e.type), amount: e.amount })) }
    }
    node.effects.list.forEach((effect, i) => (effect.amount = clip.effects[i]!.amount))
    return node.effects.list
  }

  private placeMedia(project: Project, clip: Clip, node: Node, k: number) {
    const media = node.media!
    const { width: W, height: H } = project.settings
    node.content.visible = media.ready
    const sw = media.canvas.width
    const sh = media.canvas.height
    const { left, top, right, bottom } = clip.crop
    const frame = media.texture.frame
    frame.x = Math.round(sw * left)
    frame.y = Math.round(sh * top)
    frame.width = Math.max(1, Math.round(sw * (1 - left - right)))
    frame.height = Math.max(1, Math.round(sh * (1 - top - bottom)))
    media.texture.update()
    const pick = clip.fit === 'cover' ? Math.max : Math.min
    const fit = pick(W / frame.width, H / frame.height)
    media.sprite.setSize(frame.width * fit, frame.height * fit)

    if (clip.fit === 'blur') {
      if (!media.backdrop) {
        media.backdrop = new Sprite(media.texture)
        media.backdrop.anchor.set(0.5)
        media.backdrop.filters = [new BlurFilter({ strength: 40, quality: 4 })]
        media.backdrop.tint = 0x8a8a8a
        node.root.addChildAt(media.backdrop, 0)
      }
      // El desenfoque se mide en píxeles de salida: así vista previa y exportación coinciden.
      ;(media.backdrop.filters![0] as BlurFilter).strength = 80 * k
      const cover = Math.max(W / frame.width, H / frame.height) * 1.12
      media.backdrop.setSize(frame.width * cover, frame.height * cover)
      media.backdrop.position.set(W / 2, H / 2)
      media.backdrop.visible = media.ready
    } else if (media.backdrop) media.backdrop.visible = false
  }

  private placeText(project: Project, clip: Clip, node: Node, motion: Motion) {
    const t = clip.text!
    const { width: W, height: H } = project.settings
    const k = Math.min(W, H) / 1080
    const key = JSON.stringify([t, W, H])
    if (!node.text) {
      const view = new Text({ text: '' })
      const box = new Graphics()
      node.content.addChild(box, view)
      node.text = { view, box, key: '', shown: '', content: '', width: 0, height: 0 }
    }
    const state = node.text
    const { view, box } = state
    if (state.key !== key) {
      state.key = key
      state.content = t.uppercase ? t.content.toLocaleUpperCase('es') : t.content
      const pad = (t.glow ? 48 : 24) * k
      view.style = new TextStyle({
        fontFamily: t.fontFamily,
        fontSize: t.fontSize * k,
        fill: t.color2
          ? new FillGradient({
              type: 'linear',
              start: { x: 0, y: 0 },
              end: { x: 0, y: 1 },
              textureSpace: 'local',
              colorStops: [{ offset: 0, color: t.color }, { offset: 1, color: t.color2 }]
            })
          : t.color,
        fontWeight: t.bold ? '700' : '400',
        fontStyle: t.italic ? 'italic' : 'normal',
        align: t.align,
        letterSpacing: t.letterSpacing * k,
        wordWrap: true,
        wordWrapWidth: W * 0.9,
        breakWords: true,
        padding: pad,
        stroke: t.outline ? { color: t.outline, width: t.outlineWidth * k, join: 'round' } : undefined,
        dropShadow: t.glow
          ? { color: t.glow, alpha: 1, blur: 28 * k, distance: 0 }
          : t.shadow
            ? { color: t.shadowColor, alpha: t.shadowColor === '#000000' ? 0.55 : 1, blur: t.shadowColor === '#000000' ? 8 * k : 0, distance: 6 * k }
            : undefined
      })
      view.text = state.content
      state.shown = state.content
      state.width = view.width
      state.height = view.height
      box.clear()
      if (t.background) {
        const padX = t.fontSize * k * 0.45
        const bw = state.width + padX * 2
        const bh = state.height + padX * 0.6
        const cut = Math.min(bh * 0.3, 22 * k)
        const l = -bw / 2
        const r = bw / 2
        const top = -bh / 2
        const bot = bh / 2
        box.poly([l + cut, top, r - cut, top, r, top + cut, r, bot - cut, r - cut, bot, l + cut, bot, l, bot - cut, l, top + cut])
        box.fill({ color: t.background, alpha: 0.92 })
      }
      // Anclado por la esquina del bloque completo: el texto no baila al escribirse.
      view.position.set(-state.width / 2, -state.height / 2)
    }
    const visible = revealed(state.content, motion.reveal, clip.animation?.in === 'words')
    if (state.shown !== visible) {
      state.shown = visible
      view.text = visible
    }
    view.visible = visible !== ''
  }

  private applyTransition(project: Project, layer: Layer, node: Node) {
    const { width: W, height: H } = project.settings
    const { root, mask } = node
    root.pivot.set(W / 2, H / 2)
    root.position.set(W / 2, H / 2)
    root.scale.set(1)
    root.alpha = 1
    root.mask = null
    mask.clear()
    mask.visible = false
    const t = layer.transition
    if (!t) return
    const p = t.progress
    const e = 1 - (1 - p) ** 3
    if (t.role === 'out') {
      if (t.type === 'fade') root.alpha = Math.max(0, 1 - 2 * p)
      return
    }
    switch (t.type) {
      case 'fade':
        root.alpha = Math.max(0, 2 * p - 1)
        break
      case 'dissolve':
        root.alpha = p
        break
      case 'slide-left':
        root.x += (1 - e) * W
        break
      case 'slide-up':
        root.y += (1 - e) * H
        break
      case 'zoom':
        root.alpha = e
        root.scale.set(1.35 - 0.35 * e)
        break
      case 'wipe':
        mask.rect(0, 0, Math.max(1, W * e), H).fill(0xffffff)
        mask.visible = true
        root.mask = mask
        break
      case 'hex': {
        const radius = Math.max(W, H) / 12
        const dx = radius * 1.5
        const dy = radius * Math.sqrt(3)
        for (let col = 0, x = 0; x <= W + dx; col++, x += dx) {
          for (let y = col % 2 ? dy / 2 : 0; y <= H + dy; y += dy) {
            // Los hexágonos crecen en oleada de izquierda a derecha.
            const local = Math.min(1, Math.max(0, p * 1.8 - (x / W) * 0.8))
            if (local > 0) mask.regularPoly(x, y, radius * 1.08 * local, 6, Math.PI / 6)
          }
        }
        mask.rect(0, 0, 0.01, 0.01).fill(0xffffff)
        mask.visible = true
        root.mask = mask
        break
      }
    }
  }

  /** Cierra los recursos de los clips que hace tiempo que no se dibujan. */
  private release(visible: string[]) {
    const open = visible.filter((id) => this.nodes.get(id)?.media)
    this.recent = [...open, ...this.recent.filter((id) => !open.includes(id) && this.nodes.get(id)?.media)]
    for (const id of this.recent.splice(open.length + KEEP_MEDIA)) this.destroyMedia(this.nodes.get(id)!)
  }

  private destroyMedia(node: Node) {
    const media = node.media
    if (!media) return
    void media.reader?.close()
    media.backdrop?.destroy()
    media.sprite.destroy()
    media.texture.destroy(true)
    node.media = undefined
  }

  private drop(node: Node) {
    this.destroyMedia(node)
    node.filter?.destroy()
    for (const { instance } of node.effects?.list ?? []) instance.filter?.destroy()
    node.root.destroy({ children: true })
  }

  /** Libera los recursos de clips que ya no existen. */
  private collect(project: Project) {
    const alive = new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.id)))
    for (const [id, node] of this.nodes) {
      if (!alive.has(id)) {
        this.drop(node)
        this.nodes.delete(id)
      }
    }
  }

  destroy() {
    for (const node of this.nodes.values()) this.drop(node)
    this.nodes.clear()
    for (const { sprite } of this.composites) sprite.destroy({ texture: true, textureSource: true })
    this.kit?.destroy()
    this.renderer.destroy()
  }
}
