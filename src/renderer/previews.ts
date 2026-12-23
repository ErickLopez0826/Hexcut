/**
 * Miniaturas de la biblioteca, dibujadas con el mismo código que el video:
 * transiciones, filtros y efectos se ven como van a quedar.
 */
import { Container, Sprite, Texture, autoDetectRenderer, type Renderer } from 'pixi.js'
import { GL_PREFIX } from '../core/catalog/transitions.ts'
import { createEffect, type EffectInstance } from './engine/effects.ts'
import { GlKit } from './engine/gl.ts'

export const PREVIEW_WIDTH = 160
export const PREVIEW_HEIGHT = 90

/** Dos paisajes distintos para que se note qué sale y qué entra. */
function scene(sky: [string, string], sun: string, hills: [string, string]): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = PREVIEW_WIDTH
  canvas.height = PREVIEW_HEIGHT
  const c = canvas.getContext('2d')!
  const gradient = c.createLinearGradient(0, 0, 0, PREVIEW_HEIGHT)
  gradient.addColorStop(0, sky[0])
  gradient.addColorStop(1, sky[1])
  c.fillStyle = gradient
  c.fillRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT)
  c.fillStyle = sun
  c.beginPath()
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i
    c.lineTo(112 + Math.cos(a) * 17, 30 + Math.sin(a) * 17)
  }
  c.fill()
  for (const [i, color] of hills.entries()) {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(0, PREVIEW_HEIGHT)
    c.lineTo(0, 62 + i * 12)
    c.quadraticCurveTo(40 + i * 40, 30 + i * 30, 90 + i * 20, 64 + i * 10)
    c.quadraticCurveTo(130, 80, PREVIEW_WIDTH, 50 + i * 20)
    c.lineTo(PREVIEW_WIDTH, PREVIEW_HEIGHT)
    c.fill()
  }
  return canvas
}

let samples: { a: HTMLCanvasElement; b: HTMLCanvasElement } | null = null
export const sample = () =>
  (samples ??= {
    a: scene(['#2b6cb0', '#9ae6f5'], '#fff1a8', ['#2f855a', '#1c4532']),
    b: scene(['#44205e', '#f6915c'], '#ffd9c2', ['#7b2d5b', '#2d1233'])
  })

let kit: GlKit | null = null
const glKit = () => (kit ??= new GlKit())

/** Aproximación en 2D de las transiciones propias de Hexcut. */
function builtin(c: CanvasRenderingContext2D, id: string, p: number) {
  const { a, b } = sample()
  const w = c.canvas.width
  const h = c.canvas.height
  const e = 1 - (1 - p) ** 3
  c.save()
  c.fillStyle = '#000000'
  c.fillRect(0, 0, w, h)
  if (id === 'fade') {
    c.globalAlpha = Math.abs(1 - 2 * p)
    c.drawImage(p < 0.5 ? a : b, 0, 0, w, h)
  } else {
    c.drawImage(a, 0, 0, w, h)
    if (id === 'dissolve') c.globalAlpha = p
    if (id === 'slide-left') c.translate((1 - e) * w, 0)
    if (id === 'slide-up') c.translate(0, (1 - e) * h)
    if (id === 'zoom') {
      c.globalAlpha = e
      c.translate(w / 2, h / 2)
      c.scale(1.35 - 0.35 * e, 1.35 - 0.35 * e)
      c.translate(-w / 2, -h / 2)
    }
    if (id === 'wipe' || id === 'hex') {
      c.beginPath()
      if (id === 'wipe') c.rect(0, 0, w * e, h)
      else {
        const r = w / 12
        for (let col = 0, x = 0; x <= w + r; col++, x += r * 1.5) {
          for (let y = col % 2 ? (r * Math.sqrt(3)) / 2 : 0; y <= h + r; y += r * Math.sqrt(3)) {
            const local = Math.min(1, Math.max(0, p * 1.8 - (x / w) * 0.8)) * r * 1.08
            if (local <= 0) continue
            for (let i = 0; i <= 6; i++) {
              const angle = (Math.PI / 3) * i
              c[i ? 'lineTo' : 'moveTo'](x + Math.cos(angle) * local, y + Math.sin(angle) * local)
            }
          }
        }
      }
      c.clip()
    }
    c.drawImage(b, 0, 0, w, h)
  }
  c.restore()
}

/** Prepara en segundo plano lo necesario para dibujar la transición sin tirones. */
export const prepareTransition = (id: string) =>
  id.startsWith(GL_PREFIX) ? glKit().prepare(id.slice(GL_PREFIX.length)) : Promise.resolve()

/** Dibuja la transición `id` en el instante `progress` (0..1). */
export function drawTransition(c: CanvasRenderingContext2D, id: string, progress: number) {
  if (!id.startsWith(GL_PREFIX)) return builtin(c, id, progress)
  const gl = glKit()
  const { a, b } = sample()
  gl.upload(0, a)
  gl.upload(1, b)
  gl.transition(id.slice(GL_PREFIX.length), progress, c.canvas.width, c.canvas.height)
  c.drawImage(gl.canvas, 0, 0)
}

/** Aplica un filtro a `source` (por defecto, el paisaje de muestra). */
export function drawFilter(c: CanvasRenderingContext2D, filterId: string, source: TexImageSource = sample().a) {
  const gl = glKit()
  gl.upload(0, source)
  gl.grade(filterId, 1, c.canvas.width, c.canvas.height)
  c.drawImage(gl.canvas, 0, 0)
}

let pixi: Promise<{ renderer: Renderer; stage: Container; sprite: Sprite }> | null = null
const effects = new Map<string, EffectInstance>()

function effectStage() {
  return (pixi ??= autoDetectRenderer({
    preference: 'webgl',
    width: PREVIEW_WIDTH,
    height: PREVIEW_HEIGHT,
    preserveDrawingBuffer: true,
    antialias: true
  }).then((renderer) => {
    const stage = new Container()
    const sprite = new Sprite(Texture.from(sample().a))
    stage.addChild(sprite)
    return { renderer, stage, sprite }
  }))
}

/** Muestra un efecto del catálogo en el instante `time` (segundos). */
export async function drawEffect(c: CanvasRenderingContext2D, type: string, time = 0.35, amount = 0.6) {
  const { renderer, stage, sprite } = await effectStage()
  let effect = effects.get(type)
  if (!effect) effects.set(type, (effect = createEffect(type)))
  effect.update?.({ amount, time, width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, k: PREVIEW_WIDTH / 640 })
  const motion = effect.motion?.({ amount, time })
  sprite.scale.set((motion?.scale ?? 1))
  sprite.position.set((motion?.dx ?? 0) * PREVIEW_WIDTH * 4, (motion?.dy ?? 0) * PREVIEW_HEIGHT * 4)
  sprite.filters = effect.filter ? [effect.filter] : []
  renderer.render(stage)
  c.clearRect(0, 0, c.canvas.width, c.canvas.height)
  c.drawImage(renderer.canvas as HTMLCanvasElement, 0, 0, c.canvas.width, c.canvas.height)
}
