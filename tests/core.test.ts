import { describe, it, expect } from 'vitest'
import { Editor } from '../src/core/editor.ts'
import { CommandError } from '../src/core/commands.ts'
import { clipEnd, findClip, type Asset, type Track } from '../src/core/model.ts'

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

function addAudioAsset(editor: Editor, overrides: Partial<Omit<Asset, 'id' | 'kind'>> = {}): string {
  const path = overrides.path ?? `/media/audio-${Math.random().toString(36).slice(2)}.mp3`
  const result = editor.execute('asset.add', {
    asset: {
      kind: 'audio',
      name: 'Clip audio',
      path,
      duration: 10,
      width: 0,
      height: 0,
      fps: 0,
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

function getTrack(editor: Editor, id: string): Track {
  const track = editor.project.tracks.find((t) => t.id === id)
  if (!track) throw new Error(`Track "${id}" not found`)
  return track
}

function getFirstTrack(editor: Editor, kind: Track['kind']): Track {
  const track = editor.project.tracks.find((t) => t.kind === kind)
  if (!track) throw new Error(`Track of kind "${kind}" not found`)
  return track
}

describe('clip.add', () => {
  it('appends video clips at the end of the first unlocked visual track by default', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 6 })

    const first = editor.execute('clip.add', { assetId })
    const second = editor.execute('clip.add', { assetId, duration: 4 })

    const clip1 = findClip(editor.project, first.clipId as string)!.clip
    const clip2 = findClip(editor.project, second.clipId as string)!.clip

    expect(clip1.start).toBeCloseTo(0)
    expect(clip1.duration).toBeCloseTo(6)
    expect(clip1.sourceIn).toBeCloseTo(0)
    expect(clip2.start).toBeCloseTo(6)
    expect(clip2.duration).toBeCloseTo(4)
  })

  it('respects start, sourceIn, fit, and clamps duration to remaining asset length', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })

    const result = editor.execute('clip.add', {
      assetId,
      start: 2,
      sourceIn: 4,
      duration: 20,
      fit: 'cover'
    })
    const clip = findClip(editor.project, result.clipId as string)!.clip

    expect(clip.start).toBeCloseTo(2)
    expect(clip.sourceIn).toBeCloseTo(4)
    expect(clip.duration).toBeCloseTo(6)
    expect(clip.fit).toBe('cover')
  })

  it('adds image clips with default 5s duration and zero sourceIn', () => {
    const editor = new Editor()
    const assetId = addImageAsset(editor)

    const result = editor.execute('clip.add', { assetId, sourceIn: 3 })
    const clip = findClip(editor.project, result.clipId as string)!.clip

    expect(clip.kind).toBe('image')
    expect(clip.duration).toBeCloseTo(5)
    expect(clip.sourceIn).toBeCloseTo(0)
  })

  it('places audio clips on audio tracks and rejects incompatible track kinds', () => {
    const editor = new Editor()
    const audioAssetId = addAudioAsset(editor, { duration: 8 })
    const visualTrack = getFirstTrack(editor, 'visual')

    expect(() =>
      editor.execute('clip.add', { assetId: audioAssetId, trackId: visualTrack.id })
    ).toThrow(CommandError)

    const result = editor.execute('clip.add', { assetId: audioAssetId })
    const found = findClip(editor.project, result.clipId as string)!
    expect(found.track.kind).toBe('audio')
    expect(found.clip.duration).toBeCloseTo(8)
  })

  it('rejects overlapping insertion on an explicit track and out-of-range sourceIn', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    const visualTrack = getFirstTrack(editor, 'visual')

    editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 0, duration: 5 })

    expect(() =>
      editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 3, duration: 2 })
    ).toThrow(CommandError)
    expect(() =>
      editor.execute('clip.add', { assetId, sourceIn: 10 })
    ).toThrow(CommandError)
  })
})

describe('clip.split', () => {
  it('splits a clip preserving left id, assigning new right id, and updating sourceIn, fades, and transition', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 20 })
    const added = editor.execute('clip.add', { assetId, start: 2, sourceIn: 3, duration: 10 })
    const clipId = added.clipId as string

    editor.execute('clip.update', {
      clipIds: [clipId],
      fadeIn: 1,
      fadeOut: 2,
      transition: { type: 'fade', duration: 1 }
    })

    const split = editor.execute('clip.split', { time: 6, clipIds: [clipId] })
    const newIds = split.newClipIds as string[]
    expect(newIds).toHaveLength(1)

    const left = findClip(editor.project, clipId)!.clip
    const right = findClip(editor.project, newIds[0]!)!.clip

    expect(left.start).toBeCloseTo(2)
    expect(left.duration).toBeCloseTo(4)
    expect(left.sourceIn).toBeCloseTo(3)
    expect(left.fadeIn).toBeCloseTo(1)
    expect(left.fadeOut).toBeCloseTo(0)
    expect(left.transition).toEqual({ type: 'fade', duration: 1 })

    expect(right.start).toBeCloseTo(6)
    expect(right.duration).toBeCloseTo(6)
    expect(right.sourceIn).toBeCloseTo(7)
    expect(right.fadeIn).toBeCloseTo(0)
    expect(right.fadeOut).toBeCloseTo(2)
    expect(right.transition).toBeNull()
  })

  it('calculates sourceIn and duration accurately when speed is greater than 1', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 20 })
    const added = editor.execute('clip.add', { assetId, start: 0, sourceIn: 2, duration: 10 })
    const clipId = added.clipId as string

    editor.execute('clip.speed', { clipId, speed: 2 })
    // Timeline duration is now 5s, covering source range [2, 12]
    const split = editor.execute('clip.split', { time: 2 })
    const rightId = (split.newClipIds as string[])[0]!

    const left = findClip(editor.project, clipId)!.clip
    const right = findClip(editor.project, rightId)!.clip

    expect(left.duration).toBeCloseTo(2)
    expect(left.sourceIn).toBeCloseTo(2)
    expect(left.speed).toBeCloseTo(2)

    expect(right.start).toBeCloseTo(2)
    expect(right.duration).toBeCloseTo(3)
    expect(right.sourceIn).toBeCloseTo(6)
    expect(right.speed).toBeCloseTo(2)
  })

  it('calculates sourceIn and duration accurately when speed is less than 1', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 20 })
    const added = editor.execute('clip.add', { assetId, start: 0, sourceIn: 1, duration: 5 })
    const clipId = added.clipId as string

    editor.execute('clip.speed', { clipId, speed: 0.5 })
    // Timeline duration is now 10s, covering source range [1, 6]
    const split = editor.execute('clip.split', { time: 4 })
    const rightId = (split.newClipIds as string[])[0]!

    const left = findClip(editor.project, clipId)!.clip
    const right = findClip(editor.project, rightId)!.clip

    expect(left.duration).toBeCloseTo(4)
    expect(left.sourceIn).toBeCloseTo(1)
    expect(left.speed).toBeCloseTo(0.5)

    expect(right.start).toBeCloseTo(4)
    expect(right.duration).toBeCloseTo(6)
    expect(right.sourceIn).toBeCloseTo(3)
    expect(right.speed).toBeCloseTo(0.5)
  })

  it('throws when no clip crosses the split time', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 5 })
    editor.execute('clip.add', { assetId, start: 2, duration: 4 })

    expect(() => editor.execute('clip.split', { time: 2 })).toThrow(CommandError)
    expect(() => editor.execute('clip.split', { time: 6 })).toThrow(CommandError)
    expect(() => editor.execute('clip.split', { time: 10 })).toThrow(CommandError)
  })
})

describe('clip.trim', () => {
  it('trims left edge inward updating start, duration, and sourceIn', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    const added = editor.execute('clip.add', { assetId, start: 2, sourceIn: 1, duration: 6 })
    const clipId = added.clipId as string

    editor.execute('clip.trim', { clipId, start: 4 })
    const clip = findClip(editor.project, clipId)!.clip

    expect(clip.start).toBeCloseTo(4)
    expect(clip.duration).toBeCloseTo(4)
    expect(clip.sourceIn).toBeCloseTo(3)
  })

  it('clamps left and right extensions to the source media bounds at speed 1', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    const added = editor.execute('clip.add', { assetId, start: 5, sourceIn: 2, duration: 4 })
    const clipId = added.clipId as string

    editor.execute('clip.trim', { clipId, start: 0 })
    let clip = findClip(editor.project, clipId)!.clip
    expect(clip.start).toBeCloseTo(3)
    expect(clip.sourceIn).toBeCloseTo(0)
    expect(clipEnd(clip)).toBeCloseTo(9)

    editor.execute('clip.trim', { clipId, end: 25 })
    clip = findClip(editor.project, clipId)!.clip
    expect(clip.start).toBeCloseTo(3)
    expect(clip.duration).toBeCloseTo(10)
    expect(clipEnd(clip)).toBeCloseTo(13)
  })

  it('clamps left and right extensions to the source media bounds when speed is not 1', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    const added = editor.execute('clip.add', { assetId, start: 5, sourceIn: 2, duration: 4 })
    const clipId = added.clipId as string

    editor.execute('clip.speed', { clipId, speed: 2 })
    // Now start=5, duration=2 (end=7), sourceIn=2, speed=2 (max head=1s, max tail=2s)
    editor.execute('clip.trim', { clipId, start: 0, end: 20 })
    const clip = findClip(editor.project, clipId)!.clip

    expect(clip.start).toBeCloseTo(4)
    expect(clip.sourceIn).toBeCloseTo(0)
    expect(clip.duration).toBeCloseTo(5)
    expect(clipEnd(clip)).toBeCloseTo(9)
  })

  it('rejects trims that empty the clip or overlap a neighbor', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    const visualTrack = getFirstTrack(editor, 'visual')
    const first = editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 0, duration: 4 })
    editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 5, duration: 4 })
    const clipId = first.clipId as string

    expect(() => editor.execute('clip.trim', { clipId, end: 0 })).toThrow(CommandError)
    expect(() => editor.execute('clip.trim', { clipId, end: 6 })).toThrow(CommandError)
  })
})

describe('clip.move', () => {
  it('moves a clip to a free position on the same track and to a new track', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 4 })
    const added = editor.execute('clip.add', { assetId, start: 0, duration: 4 })
    const clipId = added.clipId as string

    editor.execute('clip.move', { clipId, start: 3 })
    expect(findClip(editor.project, clipId)!.clip.start).toBeCloseTo(3)

    const initialTracks = editor.project.tracks.length
    const moved = editor.execute('clip.move', { clipId, start: 1, trackId: 'new' })
    const newTrackId = moved.trackId as string

    expect(editor.project.tracks.length).toBe(initialTracks + 1)
    expect(findClip(editor.project, clipId)!.track.id).toBe(newTrackId)
    expect(findClip(editor.project, clipId)!.clip.start).toBeCloseTo(1)
  })

  it('rejects overlapping moves without mutating the project', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 4 })
    const visualTrack = getFirstTrack(editor, 'visual')
    const first = editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 0, duration: 4 })
    editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 6, duration: 4 })
    const clipId = first.clipId as string

    const snapshot = structuredClone(editor.project)
    expect(() => editor.execute('clip.move', { clipId, start: 4 })).toThrow(CommandError)
    expect(editor.project).toEqual(snapshot)
  })

  it('rejects moving to a track of incompatible kind or locked track', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 4 })
    const audioTrack = getFirstTrack(editor, 'audio')
    const addedTrack = editor.execute('track.add', { kind: 'visual', name: 'Locked' })
    const lockedTrackId = addedTrack.trackId as string
    editor.execute('track.update', { trackId: lockedTrackId, locked: true })

    const added = editor.execute('clip.add', { assetId, start: 0, duration: 4 })
    const clipId = added.clipId as string

    expect(() => editor.execute('clip.move', { clipId, trackId: audioTrack.id })).toThrow(CommandError)
    expect(() => editor.execute('clip.move', { clipId, trackId: lockedTrackId })).toThrow(CommandError)
  })
})

describe('clip.delete', () => {
  it('leaves a gap when ripple is false', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 3 })
    const visualTrack = getFirstTrack(editor, 'visual')
    const first = editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 0, duration: 3 })
    const second = editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 3, duration: 3 })

    editor.execute('clip.delete', { clipIds: [first.clipId as string], ripple: false })

    expect(findClip(editor.project, first.clipId as string)).toBeNull()
    expect(findClip(editor.project, second.clipId as string)!.clip.start).toBeCloseTo(3)
  })

  it('shifts subsequent clips on the same track left when ripple is true', () => {
    const editor = new Editor()
    const videoId = addVideoAsset(editor, { duration: 4 })
    const audioId = addAudioAsset(editor, { duration: 10 })
    const visualTrack = getFirstTrack(editor, 'visual')

    const c1 = editor.execute('clip.add', { assetId: videoId, trackId: visualTrack.id, start: 0, duration: 2 })
    const c2 = editor.execute('clip.add', { assetId: videoId, trackId: visualTrack.id, start: 2, duration: 3 })
    const c3 = editor.execute('clip.add', { assetId: videoId, trackId: visualTrack.id, start: 5, duration: 4 })
    const audio = editor.execute('clip.add', { assetId: audioId, start: 5, duration: 5 })

    editor.execute('clip.delete', { clipIds: [c2.clipId as string], ripple: true })

    expect(findClip(editor.project, c1.clipId as string)!.clip.start).toBeCloseTo(0)
    expect(findClip(editor.project, c2.clipId as string)).toBeNull()
    expect(findClip(editor.project, c3.clipId as string)!.clip.start).toBeCloseTo(2)
    expect(findClip(editor.project, audio.clipId as string)!.clip.start).toBeCloseTo(5)
  })

  it('sums durations when deleting multiple clips on the same track with ripple', () => {
    const editor = new Editor()
    const videoId = addVideoAsset(editor, { duration: 4 })
    const visualTrack = getFirstTrack(editor, 'visual')

    const c1 = editor.execute('clip.add', { assetId: videoId, trackId: visualTrack.id, start: 0, duration: 2 })
    const c2 = editor.execute('clip.add', { assetId: videoId, trackId: visualTrack.id, start: 2, duration: 3 })
    const c3 = editor.execute('clip.add', { assetId: videoId, trackId: visualTrack.id, start: 5, duration: 4 })

    editor.execute('clip.delete', { clipIds: [c1.clipId as string, c2.clipId as string], ripple: true })

    expect(findClip(editor.project, c3.clipId as string)!.clip.start).toBeCloseTo(0)
  })
})

describe('timeline.removeRanges', () => {
  it('removes a range in the middle of a clip with ripple and updates sourceIn', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 20 })
    const visualTrack = getFirstTrack(editor, 'visual')
    const added = editor.execute('clip.add', {
      assetId,
      trackId: visualTrack.id,
      start: 0,
      sourceIn: 1,
      duration: 10
    })

    editor.execute('timeline.removeRanges', {
      ranges: [{ start: 3, end: 5 }],
      ripple: true
    })

    const clips = getTrack(editor, visualTrack.id).clips
    expect(clips).toHaveLength(2)

    expect(clips[0]!.id).toBe(added.clipId as string)
    expect(clips[0]!.start).toBeCloseTo(0)
    expect(clips[0]!.duration).toBeCloseTo(3)
    expect(clips[0]!.sourceIn).toBeCloseTo(1)

    expect(clips[1]!.id).not.toBe(added.clipId as string)
    expect(clips[1]!.start).toBeCloseTo(3)
    expect(clips[1]!.duration).toBeCloseTo(5)
    expect(clips[1]!.sourceIn).toBeCloseTo(6)
  })

  it('removes a range in the middle of a clip without ripple leaving a gap', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 20 })
    const visualTrack = getFirstTrack(editor, 'visual')
    editor.execute('clip.add', {
      assetId,
      trackId: visualTrack.id,
      start: 0,
      sourceIn: 0,
      duration: 10
    })

    editor.execute('timeline.removeRanges', {
      ranges: [{ start: 3, end: 5 }],
      ripple: false
    })

    const clips = getTrack(editor, visualTrack.id).clips
    expect(clips).toHaveLength(2)
    expect(clips[0]!.start).toBeCloseTo(0)
    expect(clips[0]!.duration).toBeCloseTo(3)
    expect(clips[1]!.start).toBeCloseTo(5)
    expect(clips[1]!.duration).toBeCloseTo(5)
    expect(clips[1]!.sourceIn).toBeCloseTo(5)
  })

  it('removes a range in the middle of a sped-up clip preserving sourceIn math', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 20 })
    const visualTrack = getFirstTrack(editor, 'visual')
    const added = editor.execute('clip.add', {
      assetId,
      trackId: visualTrack.id,
      start: 0,
      sourceIn: 2,
      duration: 12
    })
    editor.execute('clip.speed', { clipId: added.clipId as string, speed: 2 })
    // Now clip covers timeline [0, 6] and source [2, 14]

    editor.execute('timeline.removeRanges', {
      ranges: [{ start: 1, end: 3 }],
      ripple: true
    })

    const clips = getTrack(editor, visualTrack.id).clips
    expect(clips).toHaveLength(2)
    expect(clips[0]!.start).toBeCloseTo(0)
    expect(clips[0]!.duration).toBeCloseTo(1)
    expect(clips[0]!.sourceIn).toBeCloseTo(2)
    expect(clips[1]!.start).toBeCloseTo(1)
    expect(clips[1]!.duration).toBeCloseTo(3)
    expect(clips[1]!.sourceIn).toBeCloseTo(8)
  })

  it('merges overlapping and unsorted ranges and removes them accurately', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 20 })
    const visualTrack = getFirstTrack(editor, 'visual')
    editor.execute('clip.add', {
      assetId,
      trackId: visualTrack.id,
      start: 0,
      sourceIn: 0,
      duration: 10
    })

    editor.execute('timeline.removeRanges', {
      ranges: [
        { start: 6, end: 8 },
        { start: 1, end: 3 },
        { start: 2, end: 4 }
      ],
      ripple: true
    })

    const clips = getTrack(editor, visualTrack.id).clips
    expect(clips).toHaveLength(3)

    expect(clips[0]!.start).toBeCloseTo(0)
    expect(clips[0]!.duration).toBeCloseTo(1)
    expect(clips[0]!.sourceIn).toBeCloseTo(0)

    expect(clips[1]!.start).toBeCloseTo(1)
    expect(clips[1]!.duration).toBeCloseTo(2)
    expect(clips[1]!.sourceIn).toBeCloseTo(4)

    expect(clips[2]!.start).toBeCloseTo(3)
    expect(clips[2]!.duration).toBeCloseTo(2)
    expect(clips[2]!.sourceIn).toBeCloseTo(8)
  })

  it('removes markers inside ranges and shifts subsequent markers when ripple is true', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 12 })
    editor.execute('clip.add', { assetId, start: 0, duration: 12 })

    for (const time of [1, 2, 3, 5, 7, 8, 10]) {
      editor.execute('marker.add', { time, label: `M${time}` })
    }

    editor.execute('timeline.removeRanges', {
      ranges: [
        { start: 2, end: 4 },
        { start: 6, end: 8 }
      ],
      ripple: true
    })

    const markers = editor.project.markers
    expect(markers.map((m) => m.label)).toEqual(['M1', 'M5', 'M8', 'M10'])
    expect(markers.map((m) => m.time)).toEqual([
      expect.closeTo(1),
      expect.closeTo(3),
      expect.closeTo(4),
      expect.closeTo(6)
    ])
  })

  it('leaves markers untouched when ripple is false', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    editor.execute('clip.add', { assetId, start: 0, duration: 10 })
    editor.execute('marker.add', { time: 4, label: 'Keep' })
    editor.execute('marker.add', { time: 8, label: 'After' })

    editor.execute('timeline.removeRanges', {
      ranges: [{ start: 3, end: 5 }],
      ripple: false
    })

    expect(editor.project.markers.map((m) => ({ label: m.label, time: m.time }))).toEqual([
      { label: 'Keep', time: 4 },
      { label: 'After', time: 8 }
    ])
  })

  it('rejects inverted or zero-length ranges', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    editor.execute('clip.add', { assetId, start: 0, duration: 10 })

    expect(() =>
      editor.execute('timeline.removeRanges', { ranges: [{ start: 5, end: 2 }] })
    ).toThrow(CommandError)
    expect(() =>
      editor.execute('timeline.removeRanges', { ranges: [{ start: 3, end: 3 }] })
    ).toThrow(CommandError)
  })
})

describe('clip.speed', () => {
  it('adjusts duration and shifts subsequent clips left when speeding up and right when slowing down', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    const visualTrack = getFirstTrack(editor, 'visual')
    const c1 = editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 0, duration: 4 })
    const c2 = editor.execute('clip.add', { assetId, trackId: visualTrack.id, start: 4, duration: 3 })

    editor.execute('clip.speed', { clipId: c1.clipId as string, speed: 2 })
    expect(findClip(editor.project, c1.clipId as string)!.clip.duration).toBeCloseTo(2)
    expect(findClip(editor.project, c2.clipId as string)!.clip.start).toBeCloseTo(2)

    editor.execute('clip.speed', { clipId: c1.clipId as string, speed: 0.5 })
    expect(findClip(editor.project, c1.clipId as string)!.clip.duration).toBeCloseTo(8)
    expect(findClip(editor.project, c2.clipId as string)!.clip.start).toBeCloseTo(8)
  })

  it('clamps fadeIn and fadeOut to the new duration', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 10 })
    const added = editor.execute('clip.add', { assetId, start: 0, duration: 4 })
    const clipId = added.clipId as string

    editor.execute('clip.update', { clipIds: [clipId], fadeIn: 3, fadeOut: 3.5 })
    editor.execute('clip.speed', { clipId, speed: 2 })

    const clip = findClip(editor.project, clipId)!.clip
    expect(clip.duration).toBeCloseTo(2)
    expect(clip.fadeIn).toBeCloseTo(2)
    expect(clip.fadeOut).toBeCloseTo(2)
  })
})

describe('undo and redo', () => {
  it('returns false when history stacks are empty', () => {
    const editor = new Editor()
    expect(editor.canUndo).toBe(false)
    expect(editor.canRedo).toBe(false)
    expect(editor.undo()).toBe(false)
    expect(editor.redo()).toBe(false)
  })

  it('restores previous states step by step and clears redo stack on new edits', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 6 })
    const added = editor.execute('clip.add', { assetId, start: 0, duration: 6 })
    const clipId = added.clipId as string

    editor.execute('clip.move', { clipId, start: 4 })
    editor.execute('clip.update', { clipIds: [clipId], volume: 0.5 })

    expect(editor.canUndo).toBe(true)
    expect(editor.undo()).toBe(true)
    expect(findClip(editor.project, clipId)!.clip.volume).toBeCloseTo(1)
    expect(findClip(editor.project, clipId)!.clip.start).toBeCloseTo(4)

    expect(editor.undo()).toBe(true)
    expect(findClip(editor.project, clipId)!.clip.start).toBeCloseTo(0)
    expect(editor.history.redoCount).toBe(2)

    expect(editor.redo()).toBe(true)
    expect(findClip(editor.project, clipId)!.clip.start).toBeCloseTo(4)
    expect(editor.history.redoCount).toBe(1)

    // Executing a new command discards the redo branch
    editor.execute('clip.update', { clipIds: [clipId], muted: true })
    expect(editor.canRedo).toBe(false)
    expect(editor.redo()).toBe(false)
    expect(findClip(editor.project, clipId)!.clip.muted).toBe(true)
  })

  it('notifies subscribers on execute, undo, and redo', () => {
    const editor = new Editor()
    const labels: string[] = []
    const unsubscribe = editor.subscribe((event) => labels.push(event.label))

    addVideoAsset(editor, { duration: 5 })
    editor.undo()
    editor.redo()
    unsubscribe()
    editor.undo()

    expect(labels).toHaveLength(3)
    expect(labels[1]).toContain('Deshacer')
    expect(labels[2]).toContain('Rehacer')
  })
})

describe('mergeKey', () => {
  it('merges consecutive commands with the same mergeKey into one undo/redo step', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 5 })
    const added = editor.execute('clip.add', { assetId, start: 0, duration: 5 })
    const clipId = added.clipId as string
    const baseUndoCount = editor.history.undo.length

    editor.execute('clip.update', { clipIds: [clipId], volume: 1.5 }, { mergeKey: 'vol-drag' })
    editor.execute('clip.update', { clipIds: [clipId], volume: 2.0 }, { mergeKey: 'vol-drag' })
    editor.execute('clip.update', { clipIds: [clipId], volume: 2.5 }, { mergeKey: 'vol-drag' })

    expect(editor.history.undo.length).toBe(baseUndoCount + 1)
    expect(findClip(editor.project, clipId)!.clip.volume).toBeCloseTo(2.5)

    editor.undo()
    expect(findClip(editor.project, clipId)!.clip.volume).toBeCloseTo(1)

    editor.redo()
    expect(findClip(editor.project, clipId)!.clip.volume).toBeCloseTo(2.5)
  })

  it('does not merge across different mergeKeys or when redo stack is non-empty', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 5 })
    const added = editor.execute('clip.add', { assetId, start: 0, duration: 5 })
    const clipId = added.clipId as string
    const baseUndoCount = editor.history.undo.length

    editor.execute('clip.update', { clipIds: [clipId], volume: 2 }, { mergeKey: 'drag-a' })
    editor.execute('clip.update', { clipIds: [clipId], volume: 3 }, { mergeKey: 'drag-b' })
    expect(editor.history.undo.length).toBe(baseUndoCount + 2)

    editor.undo()
    editor.execute('clip.update', { clipIds: [clipId], volume: 4 }, { mergeKey: 'drag-a' })
    expect(editor.history.undo.length).toBe(baseUndoCount + 2)
  })
})

describe('invalid parameter rejection', () => {
  it('rejects unknown commands and schema-invalid parameters without changing state or history', () => {
    const editor = new Editor()
    const assetId = addVideoAsset(editor, { duration: 5 })
    const added = editor.execute('clip.add', { assetId, start: 0, duration: 5 })
    const clipId = added.clipId as string

    const snapshot = structuredClone(editor.project)
    const undoCount = editor.history.undo.length

    expect(() => editor.execute('nonexistent.command', {})).toThrow(CommandError)
    expect(() => editor.execute('clip.add', {})).toThrow(CommandError)
    expect(() => editor.execute('clip.add', { assetId, duration: 0 })).toThrow(CommandError)
    expect(() => editor.execute('clip.trim', { clipId, start: -1 })).toThrow(CommandError)
    expect(() => editor.execute('clip.speed', { clipId, speed: 0 })).toThrow(CommandError)
    expect(() => editor.execute('clip.speed', { clipId, speed: 11 })).toThrow(CommandError)
    expect(() => editor.execute('clip.delete', { clipIds: [] })).toThrow(CommandError)
    expect(() => editor.execute('timeline.removeRanges', { ranges: [] })).toThrow(CommandError)
    expect(() => editor.execute('clip.update', { clipIds: [clipId], volume: 5 })).toThrow(CommandError)
    expect(() =>
      editor.execute('clip.update', { clipIds: [clipId], transform: { opacity: 2 } })
    ).toThrow(CommandError)
    expect(() =>
      editor.execute('project.settings', { background: 'red' })
    ).toThrow(CommandError)

    expect(editor.project).toEqual(snapshot)
    expect(editor.history.undo.length).toBe(undoCount)
  })

  it('rejects missing assets, clips, and tracks with CommandError', () => {
    const editor = new Editor()

    expect(() => editor.execute('clip.add', { assetId: 'asset_missing' })).toThrow(CommandError)
    expect(() => editor.execute('clip.move', { clipId: 'clip_missing', start: 1 })).toThrow(CommandError)
    expect(() => editor.execute('track.remove', { trackId: 'track_missing' })).toThrow(CommandError)
  })
})

describe('batch', () => {
  it('es un único paso de deshacer y es atómico', async () => {
    const { Editor } = await import('../src/core/editor.ts')
    const editor = new Editor()
    editor.batch([
      { name: 'marker.add', params: { time: 1 } },
      { name: 'marker.add', params: { time: 2 } }
    ])
    expect(editor.project.markers).toHaveLength(2)
    expect(editor.history.undo).toHaveLength(1)
    expect(() =>
      editor.batch([
        { name: 'marker.add', params: { time: 3 } },
        { name: 'clip.delete', params: { clipIds: ['no-existe'] } }
      ])
    ).toThrow(/Paso 2/)
    expect(editor.project.markers).toHaveLength(2)
    editor.undo()
    expect(editor.project.markers).toHaveLength(0)
  })
})

describe('keyframes al cortar', () => {
  it('conserva el valor en el punto de corte', async () => {
    const { Editor } = await import('../src/core/editor.ts')
    const { clipValue } = await import('../src/core/evaluate.ts')
    const editor = new Editor()
    const { clipId } = editor.execute('clip.addText', { content: 'a', start: 0, duration: 4 }) as { clipId: string; changed: string[] }
    editor.execute('clip.keyframes', {
      clipId,
      property: 'x',
      points: [
        { time: 0, value: 0, easing: 'linear' },
        { time: 4, value: 1, easing: 'linear' }
      ]
    })
    editor.execute('clip.split', { time: 1 })
    const [left, right] = editor.project.tracks.flatMap((t) => t.clips)
    expect(clipValue(left!, 'x', 1)).toBeCloseTo(0.25)
    expect(clipValue(right!, 'x', 0)).toBeCloseTo(0.25)
    expect(clipValue(right!, 'x', 3)).toBeCloseTo(1)
  })
})

describe('rutas de recursos', () => {
  it('rechaza rutas de red y URLs', async () => {
    const { isLocalPath } = await import('../src/core/model.ts')
    expect(isLocalPath('C:\\videos\\a.mp4')).toBe(true)
    expect(isLocalPath('/home/u/a.mp4')).toBe(true)
    expect(isLocalPath('\\\\servidor\\recurso\\a.mp4')).toBe(false)
    expect(isLocalPath('//servidor/recurso/a.mp4')).toBe(false)
    expect(isLocalPath('https://example.com/a.mp4')).toBe(false)
    expect(isLocalPath('concat:a.mp4|b.mp4')).toBe(false)
  })
})

describe('cambio de proyecto', () => {
  it('avisa de que se reemplazó y no admite ir en un lote', async () => {
    const { Editor } = await import('../src/core/editor.ts')
    const editor = new Editor()
    const seen: boolean[] = []
    editor.subscribe((e) => seen.push(e.replaced))
    editor.execute('marker.add', { time: 1 })
    editor.execute('project.new', { name: 'otro' })
    expect(seen).toEqual([false, true])
    expect(() => editor.batch([{ name: 'project.new' }])).toThrow(/lote/)
  })
})

describe('subtitles.add', () => {
  it('usa una pista propia, sustituye los anteriores y evita solapes', async () => {
    const { Editor } = await import('../src/core/editor.ts')
    const editor = new Editor()
    const add = (segments: { start: number; end: number; text: string }[]) =>
      editor.execute('subtitles.add', { segments })
    add([
      { start: 0, end: 2, text: 'uno' },
      { start: 1.5, end: 3, text: 'dos' }
    ])
    const track = () => editor.project.tracks.find((t) => t.name === 'Subtítulos')!
    expect(track().clips.map((c) => [c.start, c.start + c.duration])).toEqual([[0, 2], [2, 3]])
    add([{ start: 5, end: 6, text: 'tres' }])
    expect(track().clips.map((c) => c.text?.content)).toEqual(['tres'])
    expect(editor.project.tracks.filter((t) => t.name === 'Subtítulos')).toHaveLength(1)
  })
})
