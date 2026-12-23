import { describe, expect, it } from 'vitest'
import thumbs from '../src/renderer/assets/thumbs.json'
import { EFFECT_CATALOG } from '../src/core/catalog/effects.ts'
import { FILTER_CATALOG } from '../src/core/catalog/filters.ts'
import { TEXT_PRESETS } from '../src/core/catalog/text.ts'
import { TRANSITION_CATALOG } from '../src/core/catalog/transitions.ts'
import { Editor } from '../src/core/editor.ts'
import { findClip } from '../src/core/model.ts'

const clip = (editor: Editor, id: string) => findClip(editor.project, id)!.clip

function withClip() {
  const editor = new Editor()
  const { assetId } = editor.execute('asset.add', {
    asset: { kind: 'video', name: 'v', path: 'C:\\v.mp4', duration: 10, width: 1920, height: 1080, fps: 30, hasAudio: true }
  })
  const { clipId } = editor.execute('clip.add', { assetId: assetId as string })
  return { editor, clipId: clipId as string }
}

describe('catálogos', () => {
  it('tienen cantidad y no repiten ids', () => {
    for (const [list, minimum] of [[TRANSITION_CATALOG, 400], [FILTER_CATALOG, 60], [EFFECT_CATALOG, 30], [TEXT_PRESETS, 40]] as const) {
      expect(list.length).toBeGreaterThanOrEqual(minimum)
      expect(new Set(list.map((item) => item.id)).size).toBe(list.length)
    }
  })

  it('cada transición y efecto tiene su miniatura (si falla: node scripts/thumbnails.mjs)', () => {
    expect(thumbs.transitions.ids).toEqual(TRANSITION_CATALOG.map((t) => t.id))
    expect(thumbs.effects.ids).toEqual(EFFECT_CATALOG.map((e) => e.id))
  })

  it('todos los estilos de texto se pueden añadir', () => {
    const editor = new Editor()
    TEXT_PRESETS.forEach((preset, i) =>
      editor.execute('clip.addText', { content: preset.name, start: i * 5, style: preset.style, animation: preset.animation })
    )
    expect(editor.project.tracks.flatMap((t) => t.clips)).toHaveLength(TEXT_PRESETS.length)
  })
})

describe('lo aplicado a un clip', () => {
  it('se pone, se ajusta y se quita', () => {
    const { editor, clipId } = withClip()
    editor.execute('clip.update', {
      clipIds: [clipId],
      filter: FILTER_CATALOG[5]!.id,
      filterAmount: 0.4,
      effects: [{ type: 'blur', amount: 0.5 }],
      transition: { type: 'gl:Swirl', duration: 1 }
    })
    expect(clip(editor, clipId)).toMatchObject({ filterAmount: 0.4, effects: [{ type: 'blur' }], transition: { type: 'gl:Swirl' } })
    editor.execute('clip.update', { clipIds: [clipId], filter: 'none', effects: [], transition: null })
    expect(clip(editor, clipId)).toMatchObject({ filter: 'none', effects: [], transition: null })
  })

  it('rechaza ids que no existen', () => {
    const { editor, clipId } = withClip()
    for (const patch of [{ filter: 'no-existe' }, { transition: { type: 'gl:NoExiste', duration: 1 } }, { effects: [{ type: 'no-existe', amount: 1 }] }]) {
      expect(() => editor.execute('clip.update', { clipIds: [clipId], ...patch })).toThrow()
    }
  })

  it('el recorte no puede comerse la imagen entera', () => {
    const { editor, clipId } = withClip()
    expect(() => editor.execute('clip.update', { clipIds: [clipId], crop: { left: 0.6, right: 0.6 } })).toThrow()
  })

  it('la animación de entrada y salida no se duplica al cortar', () => {
    const { editor, clipId } = withClip()
    editor.execute('clip.update', { clipIds: [clipId], animation: { in: 'fade', out: 'fade' } })
    editor.execute('clip.split', { clipId, time: 5 })
    const [first, second] = editor.project.tracks.flatMap((t) => t.clips).sort((a, b) => a.start - b.start)
    expect([first!.animation?.in, first!.animation?.out ?? null]).toEqual(['fade', null])
    expect([second!.animation?.in ?? null, second!.animation?.out]).toEqual([null, 'fade'])
  })
})

describe('pistas', () => {
  it('quitar una pista con clips se puede deshacer', () => {
    const { editor, clipId } = withClip()
    const { track } = findClip(editor.project, clipId)!
    editor.execute('track.remove', { trackId: track.id })
    expect(findClip(editor.project, clipId)).toBeNull()
    editor.undo()
    expect(findClip(editor.project, clipId)).not.toBeNull()
  })
})

describe('proyectos de la versión anterior', () => {
  it('se abren aunque no tengan las propiedades nuevas', () => {
    const { editor, clipId } = withClip()
    editor.execute('clip.addText', { content: 'Hola', start: 0 })
    const old = structuredClone(editor.project) as any
    for (const track of old.tracks) {
      for (const c of track.clips) {
        delete c.filterAmount
        delete c.effects
        delete c.animation
        if (c.text) for (const key of ['color2', 'glow', 'letterSpacing', 'uppercase', 'shadowColor']) delete c.text[key]
      }
    }
    const fresh = new Editor()
    fresh.execute('project.load', { project: old })
    expect(clip(fresh, clipId)).toMatchObject({ filterAmount: 1, effects: [], animation: null })
    expect(fresh.project.tracks.flatMap((t) => t.clips).find((c) => c.text)!.text).toMatchObject({ content: 'Hola', uppercase: false })
  })
})

describe('varios clips a la vez', () => {
  function three() {
    const { editor, clipId } = withClip()
    const assetId = findClip(editor.project, clipId)!.clip.assetId!
    const second = editor.execute('clip.add', { assetId, start: 10 }).clipId as string
    const third = editor.execute('clip.add', { assetId, start: 20 }).clipId as string
    return { editor, ids: [clipId, second, third] }
  }
  const starts = (editor: Editor, ids: string[]) => ids.map((id) => clip(editor, id).start)

  it('se mueven juntos y se deshace de una vez', () => {
    const { editor, ids } = three()
    editor.execute('timeline.moveClips', { clipIds: ids, delta: 5 })
    expect(starts(editor, ids)).toEqual([5, 15, 25])
    editor.undo()
    expect(starts(editor, ids)).toEqual([0, 10, 20])
  })

  it('el grupo frena entero al llegar al principio', () => {
    const { editor, ids } = three()
    editor.execute('clip.delete', { clipIds: [ids[0]] })
    editor.execute('timeline.moveClips', { clipIds: ids.slice(1), delta: -50 })
    expect(starts(editor, ids.slice(1))).toEqual([0, 10])
  })

  it('si uno chocaría, no se mueve ninguno', () => {
    const { editor, ids } = three()
    expect(() => editor.execute('timeline.moveClips', { clipIds: [ids[0], ids[1]], delta: 5 })).toThrow()
    expect(starts(editor, ids)).toEqual([0, 10, 20])
  })

  it('suben de pista si la hay', () => {
    const { editor, ids } = three()
    expect(() => editor.execute('timeline.moveClips', { clipIds: ids, trackOffset: 5 })).toThrow()
    const lane = () => editor.project.tracks.filter((t) => t.kind === 'visual').findIndex((t) => t.clips.some((c) => c.id === ids[0]))
    const before = lane()
    editor.execute('track.add', { kind: 'visual' })
    editor.execute('timeline.moveClips', { clipIds: ids, trackOffset: 1 })
    const track = findClip(editor.project, ids[0]!)!.track
    expect(track.clips).toHaveLength(3)
    expect(lane()).toBe(before + 1)
  })

  it('un efecto se suma sin borrar los que ya tenía cada uno', () => {
    const { editor, ids } = three()
    editor.execute('clip.update', { clipIds: [ids[0]], effects: [{ type: 'blur', amount: 0.5 }] })
    editor.execute('clip.update', { clipIds: ids, addEffect: { type: 'glitch', amount: 0.6 } })
    expect(ids.map((id) => clip(editor, id!).effects.map((e) => e.type))).toEqual([['blur', 'glitch'], ['glitch'], ['glitch']])
    editor.execute('clip.update', { clipIds: ids, removeEffect: 'glitch' })
    expect(clip(editor, ids[0]!).effects.map((e) => e.type)).toEqual(['blur'])
  })
})
