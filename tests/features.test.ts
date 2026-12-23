import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { mergeRegions, placeWords, toCaptions, type Region, type Word } from '../src/core/captions.ts'
import { SOUND_CATALOG } from '../src/core/catalog/sounds.ts'
import { CommandError } from '../src/core/commands.ts'
import { Editor } from '../src/core/editor.ts'
import { findClip, type Asset } from '../src/core/model.ts'
import { parseGeminiModels } from '../src/shared/models.ts'

const SOUNDS_DIR = fileURLToPath(new URL('../resources/sounds', import.meta.url))

function addVideoAsset(editor: Editor, overrides: Partial<Omit<Asset, 'id' | 'kind'>> = {}): string {
  const path = overrides.path ?? `/media/video-${Math.random().toString(36).slice(2)}.mp4`
  const result = editor.execute('asset.add', {
    asset: {
      kind: 'video',
      name: 'Clip video',
      path,
      duration: 10,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
      ...overrides
    }
  })
  return result.assetId as string
}

function addImageAsset(editor: Editor, overrides: Partial<Omit<Asset, 'id' | 'kind'>> = {}): string {
  const path = overrides.path ?? `/media/image-${Math.random().toString(36).slice(2)}.png`
  const result = editor.execute('asset.add', {
    asset: {
      kind: 'image',
      name: 'Clip image',
      path,
      duration: 0,
      width: 1920,
      height: 1080,
      fps: 0,
      hasAudio: false,
      ...overrides
    }
  })
  return result.assetId as string
}

describe('captions.mergeRegions', () => {
  it('adds padding, sorts unsorted regions, and merges close intervals', () => {
    const regions = mergeRegions(
      [
        { start: 2.7, end: 3.5 },
        { start: 1.0, end: 2.0 },
        { start: 5.0, end: 6.0 }
      ],
      10
    )

    expect(regions).toHaveLength(2)
    expect(regions[0]!.start).toBeCloseTo(0.8)
    expect(regions[0]!.end).toBeCloseTo(3.7)
    expect(regions[1]!.start).toBeCloseTo(4.8)
    expect(regions[1]!.end).toBeCloseTo(6.2)
  })

  it('clamps regions to 0 and duration and drops out-of-range regions', () => {
    const regions = mergeRegions(
      [
        { start: 0.05, end: 1.0 },
        { start: 9.5, end: 10.5 },
        { start: 12.0, end: 15.0 }
      ],
      10
    )

    expect(regions).toHaveLength(2)
    expect(regions[0]!.start).toBeCloseTo(0)
    expect(regions[0]!.end).toBeCloseTo(1.2)
    expect(regions[1]!.start).toBeCloseTo(9.3)
    expect(regions[1]!.end).toBeCloseTo(10)
  })

  it('returns an empty list when given no regions', () => {
    expect(mergeRegions([], 10)).toEqual([])
  })
})

describe('captions.placeWords', () => {
  const regions: Region[] = [
    { start: 10, end: 12, at: 0 },
    { start: 20, end: 23, at: 3 }
  ]

  it('maps trimmed audio word timestamps back to original audio times', () => {
    const words: Word[] = [
      { text: 'Hola', start: 0.5, end: 1.0 },
      { text: 'mundo', start: 4.0, end: 4.8 }
    ]

    const placed = placeWords(words, regions)
    expect(placed).toHaveLength(2)
    expect(placed[0]!.text).toBe('Hola')
    expect(placed[0]!.start).toBeCloseTo(10.5)
    expect(placed[0]!.end).toBeCloseTo(11.0)
    expect(placed[1]!.text).toBe('mundo')
    expect(placed[1]!.start).toBeCloseTo(21.0)
    expect(placed[1]!.end).toBeCloseTo(21.8)
  })

  it('snaps words falling in a gap between regions to the nearest region', () => {
    const words: Word[] = [
      { text: 'antes', start: 2.1, end: 2.3 },
      { text: 'después', start: 2.7, end: 2.9 }
    ]

    const placed = placeWords(words, regions)
    expect(placed[0]!.start).toBeCloseTo(12.0)
    expect(placed[0]!.end).toBeCloseTo(12.05)
    expect(placed[1]!.start).toBeCloseTo(20.0)
    expect(placed[1]!.end).toBeCloseTo(20.05)
  })

  it('returns input words unchanged when there are no regions', () => {
    const words: Word[] = [{ text: 'Hola', start: 1, end: 2 }]
    expect(placeWords(words, [])).toEqual(words)
  })
})

describe('captions.toCaptions', () => {
  it('splits captions on pauses greater than 0.8s and keeps shorter pauses together', () => {
    const captions = toCaptions([
      { start: 0, end: 1.0, text: 'Hola' },
      { start: 1.7, end: 2.2, text: 'mundo' },
      { start: 3.1, end: 3.8, text: 'nuevo' }
    ])

    expect(captions).toHaveLength(2)
    expect(captions[0]!.text).toBe('Hola mundo')
    expect(captions[0]!.start).toBeCloseTo(0)
    expect(captions[0]!.end).toBeCloseTo(2.2)
    expect(captions[1]!.text).toBe('nuevo')
    expect(captions[1]!.start).toBeCloseTo(3.1)
    expect(captions[1]!.end).toBeCloseTo(3.8)
  })

  it('splits captions when adding a word would exceed 42 characters', () => {
    const first = 'a'.repeat(25)
    const second = 'b'.repeat(16)
    const captions = toCaptions([
      { start: 0, end: 1.0, text: first },
      { start: 1.1, end: 2.0, text: second },
      { start: 2.1, end: 2.9, text: 'c' }
    ])

    expect(captions).toHaveLength(2)
    expect(captions[0]!.text).toBe(`${first} ${second}`)
    expect(captions[0]!.text.length).toBe(42)
    expect(captions[1]!.text).toBe('c')
  })

  it('splits captions when duration would exceed 5 seconds', () => {
    const captions = toCaptions([
      { start: 0, end: 2.5, text: 'Primera' },
      { start: 2.6, end: 5.0, text: 'parte' },
      { start: 5.1, end: 5.8, text: 'siguiente' }
    ])

    expect(captions).toHaveLength(2)
    expect(captions[0]!.text).toBe('Primera parte')
    expect(captions[1]!.text).toBe('siguiente')
  })

  it('attaches standalone punctuation without spaces and splits after sentence-ending punctuation', () => {
    const captions = toCaptions([
      { start: 0, end: 0.4, text: 'Hola' },
      { start: 0.4, end: 0.5, text: ',' },
      { start: 0.6, end: 1.0, text: 'amigo' },
      { start: 1.0, end: 1.1, text: '.' },
      { start: 1.3, end: 2.1, text: 'Adiós' }
    ])

    expect(captions).toHaveLength(2)
    expect(captions[0]!.text).toBe('Hola, amigo.')
    expect(captions[0]!.end).toBeCloseTo(1.1)
    expect(captions[1]!.text).toBe('Adiós')
  })

  it('discards a standalone dot, ten consecutive dots, [Música], and amara.org credits', () => {
    expect(toCaptions([{ start: 0, end: 0.2, text: '.' }])).toEqual([])

    const tenDots: Word[] = Array.from({ length: 10 }, (_, i) => ({
      start: i * 0.2,
      end: i * 0.2 + 0.1,
      text: '.'
    }))
    expect(toCaptions(tenDots)).toEqual([])

    expect(toCaptions([{ start: 0, end: 1.0, text: '[Música]' }])).toEqual([])

    expect(
      toCaptions([
        { start: 0, end: 0.5, text: 'Subtítulos' },
        { start: 0.5, end: 1.0, text: 'por' },
        { start: 1.0, end: 1.5, text: 'amara.org' }
      ])
    ).toEqual([])
  })

  it('extends very short captions to 0.7s without overlapping the next caption', () => {
    const captions = toCaptions([
      { start: 0, end: 0.2, text: 'Hola.' },
      { start: 0.5, end: 0.6, text: 'Ya.' },
      { start: 2.0, end: 2.1, text: 'Fin.' }
    ])

    expect(captions).toHaveLength(3)
    expect(captions[0]!.start).toBeCloseTo(0)
    expect(captions[0]!.end).toBeCloseTo(0.5)
    expect(captions[1]!.start).toBeCloseTo(0.5)
    expect(captions[1]!.end).toBeCloseTo(1.2)
    expect(captions[2]!.start).toBeCloseTo(2.0)
    expect(captions[2]!.end).toBeCloseTo(2.7)
  })
})

describe('models.parseGeminiModels', () => {
  it('groups efforts in low-to-max order, orders families, and ignores non-gemini/status lines', () => {
    const output = [
      'Fetching available models...',
      'claude-sonnet-4-6-high\tClaude Sonnet 4.6 (High)',
      'orchestrator-neon\tOrchestrator (Neon)',
      'gemini-4-helium-medium\tGemini Helium (Medium)',
      'gemini-4-neon-high\tGemini Neon (High)',
      'gemini-4-hydrogen-low\tGemini Hydrogen (Low)',
      'gemini-4-carbon-max\tGemini Carbon (Max)',
      'gemini-4-neon-low\tGemini Neon (Low)',
      'gemini-4-neon-xhigh\tGemini Neon (XHigh)',
      'gemini-4-neon-max\tGemini Neon (Max)',
      'gemini-4-neon-medium\tGemini Neon (Medium)',
      'gemini-4-carbon-low\tGemini Carbon (Low)'
    ].join('\n')

    const models = parseGeminiModels(output)
    expect(models.map((m) => m.id)).toEqual([
      'gemini-4-carbon',
      'gemini-4-neon',
      'gemini-4-hydrogen',
      'gemini-4-helium'
    ])
    expect(models[0]!.name).toBe('Gemini Carbon')
    expect(models[0]!.efforts).toEqual(['low', 'max'])
    expect(models[1]!.name).toBe('Gemini Neon')
    expect(models[1]!.efforts).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(models[2]!.efforts).toEqual(['low'])
    expect(models[3]!.efforts).toEqual(['medium'])
  })
})

describe('catalog.sounds', () => {
  it('has over 100 entries with unique ids, positive durations, and existing .ogg files', () => {
    expect(SOUND_CATALOG.length).toBeGreaterThan(100)

    const ids = SOUND_CATALOG.map((s) => s.id)
    expect(new Set(ids).size).toBe(SOUND_CATALOG.length)

    const invalidDurations = SOUND_CATALOG.filter((s) => !Number.isFinite(s.duration) || s.duration <= 0)
    expect(invalidDurations).toEqual([])

    const missingFiles = SOUND_CATALOG.filter((s) => !existsSync(join(SOUNDS_DIR, `${s.id}.ogg`))).map((s) => s.id)
    expect(missingFiles).toEqual([])
  })
})

describe('clip.update assetId', () => {
  it('replaces the asset of an image clip and restores it on undo', () => {
    const editor = new Editor()
    const img1 = addImageAsset(editor, { name: 'First' })
    const img2 = addImageAsset(editor, { name: 'Second' })
    const added = editor.execute('clip.add', { assetId: img1 })
    const clipId = added.clipId as string

    editor.execute('clip.update', { clipIds: [clipId], assetId: img2 })
    expect(findClip(editor.project, clipId)!.clip.assetId).toBe(img2)

    expect(editor.undo()).toBe(true)
    expect(findClip(editor.project, clipId)!.clip.assetId).toBe(img1)
  })

  it('rejects changing assetId on a video clip, to a non-image asset, or to a missing asset', () => {
    const editor = new Editor()
    const video1 = addVideoAsset(editor)
    const video2 = addVideoAsset(editor)
    const img1 = addImageAsset(editor)
    const img2 = addImageAsset(editor)

    const videoClipId = editor.execute('clip.add', { assetId: video1 }).clipId as string
    const imageClipId = editor.execute('clip.add', { assetId: img1 }).clipId as string

    expect(() =>
      editor.execute('clip.update', { clipIds: [videoClipId], assetId: video2 })
    ).toThrow(CommandError)
    expect(() =>
      editor.execute('clip.update', { clipIds: [videoClipId], assetId: img2 })
    ).toThrow(CommandError)
    expect(() =>
      editor.execute('clip.update', { clipIds: [imageClipId], assetId: video1 })
    ).toThrow(CommandError)
    expect(() =>
      editor.execute('clip.update', { clipIds: [imageClipId], assetId: 'asset_missing' })
    ).toThrow(CommandError)

    expect(findClip(editor.project, videoClipId)!.clip.assetId).toBe(video1)
    expect(findClip(editor.project, imageClipId)!.clip.assetId).toBe(img1)
  })
})
