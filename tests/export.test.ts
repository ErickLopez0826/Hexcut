import { describe, expect, it } from 'vitest'
import { audioGain, loudnessGain } from '../src/core/evaluate.ts'
import { FORMATS, createProject, projectSchema, type Clip } from '../src/core/model.ts'
import { estimateBytes, outputSize } from '../src/shared/exportFormats.ts'

const decibels = (gain: number) => 20 * Math.log10(gain)

describe('volumen', () => {
  it('el porcentaje es lo fuerte que se oye: 10 dB por cada mitad o doble', () => {
    expect(loudnessGain(1)).toBe(1)
    expect(decibels(loudnessGain(0.5))).toBeCloseTo(-10, 5)
    expect(decibels(loudnessGain(2))).toBeCloseTo(10, 5)
    expect(decibels(loudnessGain(0.01))).toBeLessThan(-60)
    expect(loudnessGain(0)).toBe(0)
  })

  it('los fundidos se aplican encima del volumen', () => {
    const clip = { muted: false, volume: 0.5, duration: 4, fadeIn: 2, fadeOut: 0, keyframes: {} } as unknown as Clip
    expect(audioGain(clip, 1)).toBeCloseTo(loudnessGain(0.5) / 2, 10)
    expect(audioGain(clip, 3)).toBeCloseTo(loudnessGain(0.5), 10)
  })
})

describe('formatos', () => {
  it('Reels y TikTok son un solo formato', () => {
    expect(Object.keys(FORMATS)).not.toContain('tiktok')
  })

  it('un proyecto antiguo en TikTok se abre como Reels / TikTok', () => {
    const old = createProject()
    const loaded = projectSchema.parse({ ...old, settings: { ...old.settings, format: 'tiktok', width: 1080, height: 1920 } })
    expect(loaded.settings.format).toBe('reels')
  })
})

describe('exportación', () => {
  it('da tamaños pares con el lado corto pedido', () => {
    expect(outputSize({ width: 1080, height: 1920 }, 720)).toEqual({ width: 720, height: 1280 })
    expect(outputSize({ width: 1920, height: 1080 }, 480)).toEqual({ width: 854, height: 480 })
  })

  it('estima según el formato', () => {
    const base = { width: 1920, height: 1080, fps: 30, quality: 'alta' as const, audioKbps: 192, duration: 10 }
    expect(estimateBytes({ ...base, format: 'mp3' })).toBe(240_000)
    expect(estimateBytes({ ...base, format: 'wav' })).toBe(1_920_000)
    expect(estimateBytes({ ...base, format: 'gif' })).toBeNull()
    expect(estimateBytes({ ...base, format: 'mp4' })!).toBeGreaterThan(estimateBytes({ ...base, fps: 24, format: 'mp4' })!)
  })
})
