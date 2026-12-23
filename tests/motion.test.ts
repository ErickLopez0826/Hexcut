import { describe, expect, it } from 'vitest'
import { Editor } from '../src/core/editor.ts'
import { clipValue } from '../src/core/evaluate.ts'
import type { Asset } from '../src/core/model.ts'
import { motionPoints } from '../src/core/motion.ts'

const video: Omit<Asset, 'id'> = { kind: 'video', name: 'v.mp4', path: 'C:/v.mp4', duration: 60, width: 1920, height: 1080, fps: 30, hasAudio: true }

/** Un clip de 10 s. */
function setup() {
  const editor = new Editor()
  const assetId = editor.execute('asset.add', { asset: video })['assetId'] as string
  const clipId = editor.execute('clip.add', { assetId, duration: 10 })['clipId'] as string
  const clip = () => editor.project.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId)!
  return { editor, clipId, clip }
}

describe('movimiento', () => {
  it('lleva el clip del sitio en que está al destino en el tiempo pedido', () => {
    const { editor, clipId, clip } = setup()
    editor.execute('clip.animate', { clipId, start: 1, duration: 2, to: { x: 0.4 }, easing: 'linear' })
    expect(clipValue(clip(), 'x', 0)).toBe(0)
    expect(clipValue(clip(), 'x', 2)).toBeCloseTo(0.2)
    expect(clipValue(clip(), 'x', 3)).toBeCloseTo(0.4)
    expect(clipValue(clip(), 'x', 9)).toBeCloseTo(0.4)
  })

  it('encadena movimientos sin perder los anteriores', () => {
    const { editor, clipId, clip } = setup()
    editor.execute('clip.animate', { clipId, start: 0, duration: 2, to: { x: 0.4 } })
    editor.execute('clip.animate', { clipId, start: 4, duration: 1, to: { x: -0.4, scale: 2 } })
    expect(motionPoints(clip()).map((p) => p.time)).toEqual([0, 2, 4, 5])
    expect(clipValue(clip(), 'x', 3)).toBeCloseTo(0.4)
    expect(clipValue(clip(), 'x', 8)).toBeCloseTo(-0.4)
    expect(clipValue(clip(), 'scale', 1)).toBe(1)
  })

  it('colocar junto a un punto lo ajusta en vez de crear otro', () => {
    const { editor, clipId, clip } = setup()
    editor.execute('clip.animate', { clipId, start: 0, duration: 2, to: { x: 0.4 } })
    editor.execute('clip.pose', { clipId, time: 2 + 1 / 30, x: 0.1 })
    expect(motionPoints(clip()).map((p) => p.time)).toEqual([0, 2])
    expect(clipValue(clip(), 'x', 2)).toBeCloseTo(0.1)
  })

  it('sin animación, colocar cambia la posición fija', () => {
    const { editor, clipId, clip } = setup()
    editor.execute('clip.pose', { clipId, time: 3, x: 0.3, y: -0.2 })
    expect(clip().transform.x).toBe(0.3)
    expect(clip().keyframes.x).toBeUndefined()
  })

  it('quitar todos los puntos deja el clip donde estaba el último', () => {
    const { editor, clipId, clip } = setup()
    editor.execute('clip.animate', { clipId, start: 0, duration: 2, to: { x: 0.4 } })
    editor.execute('clip.motionPoint', { clipId, time: 0, remove: true })
    editor.execute('clip.motionPoint', { clipId, time: 2, remove: true })
    expect(clip().keyframes.x).toBeUndefined()
    expect(clip().transform.x).toBe(0.4)
  })

  it('respeta los permisos y deja la marca de la IA', () => {
    const { editor, clipId, clip } = setup()
    editor.execute('clip.animate', { clipId, duration: 2, to: { x: 0.4 } }, { source: 'ai' })
    expect(clip().ai?.length).toBeGreaterThan(0)
  })
})
