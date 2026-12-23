import { describe, expect, it } from 'vitest'
import { Editor } from '../src/core/editor.ts'
import type { Asset, Project } from '../src/core/model.ts'

const AI = { source: 'ai' as const }
const video: Omit<Asset, 'id'> = { kind: 'video', name: 'v.mp4', path: 'C:/v.mp4', duration: 60, width: 1920, height: 1080, fps: 30, hasAudio: true }

/** Dos clips seguidos de 10 s en "Video 1". */
function setup() {
  const editor = new Editor()
  const assetId = editor.execute('asset.add', { asset: video })['assetId'] as string
  const a = editor.execute('clip.add', { assetId, duration: 10 })['clipId'] as string
  const b = editor.execute('clip.add', { assetId, duration: 10 })['clipId'] as string
  const track = () => editor.project.tracks.find((t) => t.clips.some((c) => c.id === b))!
  const clip = (id: string) => editor.project.tracks.flatMap((t) => t.clips).find((c) => c.id === id)!
  return { editor, assetId, a, b, track, clip }
}

const clipCount = (p: Project) => p.tracks.reduce((n, t) => n + t.clips.length, 0)

describe('huella de la IA', () => {
  it('apunta lo que cambia y no marca lo que hace una persona', () => {
    const { editor, a, b, clip } = setup()
    expect(clip(a).ai).toBeUndefined()
    editor.execute('clip.update', { clipIds: [a], filter: 'sepia' }, AI)
    editor.execute('clip.update', { clipIds: [b], volume: 0.5 })
    expect(clip(a).ai).toEqual(['filtro'])
    expect(clip(b).ai).toBeUndefined()
  })

  it('borra la marca cuando una persona cambia eso mismo, y deshacer la recupera', () => {
    const { editor, a, clip } = setup()
    editor.execute('clip.update', { clipIds: [a], filter: 'sepia', volume: 0.5 }, AI)
    editor.execute('clip.update', { clipIds: [a], filter: 'none' })
    expect(clip(a).ai).toEqual(['sonido'])
    editor.execute('clip.update', { clipIds: [a], volume: 1 })
    expect(clip(a).ai).toBeUndefined()
    editor.undo()
    expect(clip(a).ai).toEqual(['sonido'])
  })

  it('marca como creado lo que añade y como corte lo que parte', () => {
    const { editor, assetId, a, clip } = setup()
    const added = editor.execute('clip.add', { assetId, duration: 3 }, AI)['clipId'] as string
    expect(clip(added).ai).toEqual(['creado'])
    editor.execute('clip.split', { clipIds: [a], time: 4 }, AI)
    expect(clip(a).ai).toEqual(['corte'])
  })

  it('al quitar fragmentos no marca lo que solo se desplaza', () => {
    const { editor, b, clip } = setup()
    editor.execute('timeline.removeRanges', { ranges: [{ start: 2, end: 4 }], ripple: true }, AI)
    expect(clip(b).ai).toBeUndefined()
  })

  it('funciona igual dentro de un lote', () => {
    const { editor, a, clip } = setup()
    editor.batch([{ name: 'clip.update', params: { clipIds: [a], filter: 'sepia' } }], AI)
    expect(clip(a).ai).toEqual(['filtro'])
  })
})

describe('permisos de la IA', () => {
  it('no puede cambiar, mover ni borrar un clip protegido, pero la persona sí', () => {
    const { editor, a, clip } = setup()
    editor.execute('protect.set', { clipIds: [a], protected: true })
    const before = editor.project
    expect(() => editor.execute('clip.update', { clipIds: [a], filter: 'sepia' }, AI)).toThrow(/protegido/)
    expect(() => editor.execute('clip.delete', { clipIds: [a] }, AI)).toThrow(/protegido/)
    expect(() => editor.execute('clip.split', { clipIds: [a], time: 3 }, AI)).toThrow(/protegido/)
    expect(() => editor.batch([{ name: 'clip.delete', params: { clipIds: [a] } }], AI)).toThrow(/protegido/)
    expect(editor.project).toBe(before)
    editor.execute('clip.update', { clipIds: [a], filter: 'sepia' })
    expect(clip(a).filter).toBe('sepia')
  })

  it('no puede desplazar un clip protegido quitando algo anterior', () => {
    const { editor, b } = setup()
    editor.execute('protect.set', { clipIds: [b], protected: true })
    expect(() => editor.execute('timeline.removeRanges', { ranges: [{ start: 1, end: 3 }], ripple: true }, AI)).toThrow(/protegido/)
  })

  it('sí puede cambiar lo que no está protegido', () => {
    const { editor, a, b, clip } = setup()
    editor.execute('protect.set', { clipIds: [a], protected: true })
    editor.execute('clip.update', { clipIds: [b], filter: 'sepia' }, AI)
    expect(clip(b).filter).toBe('sepia')
  })

  it('una pista protegida no admite cambios, clips nuevos ni que la quiten', () => {
    const { editor, assetId, a, track } = setup()
    const id = track().id
    editor.execute('protect.set', { trackId: id, protected: true })
    const count = clipCount(editor.project)
    expect(() => editor.execute('clip.add', { assetId, trackId: id, duration: 2 }, AI)).toThrow(/protegida/)
    expect(() => editor.execute('track.update', { trackId: id, muted: true }, AI)).toThrow(/protegida/)
    expect(() => editor.execute('track.remove', { trackId: id }, AI)).toThrow(/protegida/)
    expect(() => editor.execute('clip.update', { clipIds: [a], volume: 0 }, AI)).toThrow(/protegida/)
    expect(() => editor.execute('project.new', {}, AI)).toThrow(/protegida/)
    expect(clipCount(editor.project)).toBe(count)
  })

  it('no puede quitarse la protección deshaciendo', () => {
    const { editor, a, clip } = setup()
    editor.execute('protect.set', { clipIds: [a], protected: true })
    expect(() => editor.undo('ai')).toThrow(/protegido/)
    expect(clip(a).aiLock).toBe(true)
    expect(editor.undo()).toBe(true)
  })

  it('la copia que hace la IA de un clip protegido queda libre', () => {
    const { editor, a, clip } = setup()
    editor.execute('protect.set', { clipIds: [a], protected: true })
    const copy = (editor.execute('clip.duplicate', { clipId: a }, AI)['clipId'] as string)
    expect(clip(copy).aiLock).toBeUndefined()
    expect(clip(a).aiLock).toBe(true)
  })
})
