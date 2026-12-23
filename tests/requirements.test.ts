import { describe, expect, it } from 'vitest'
import {
  computeThreads,
  cpuMinutes,
  featureReport,
  recommendedSubtitles,
  resolveSubtitles,
  usesGpu,
  type SystemInfo
} from '../src/shared/requirements.ts'

const pc = (changes: Partial<SystemInfo> = {}): SystemInfo => ({ ramGB: 31.8, threads: 12, cpu: 'prueba', gpu: null, ...changes })
const nvidia = (vramGB: number) => ({ name: 'NVIDIA', vramGB, nvidia: true })
const status = (info: SystemInfo) => Object.fromEntries(featureReport(info).map((f) => [f.id, f.status]))

describe('modelo de subtítulos según el equipo', () => {
  it('con gráfica suficiente usa la máxima calidad', () => {
    expect(recommendedSubtitles(pc({ gpu: nvidia(8) }))).toBe('max')
    expect(recommendedSubtitles(pc({ gpu: nvidia(4) }))).toBe('max')
  })

  it('con poca memoria de video baja a la equilibrada', () => {
    expect(recommendedSubtitles(pc({ gpu: nvidia(2) }))).toBe('balanced')
  })

  it('sin NVIDIA usa la ligera en el procesador', () => {
    expect(recommendedSubtitles(pc())).toBe('fast')
    expect(recommendedSubtitles(pc({ gpu: { name: 'AMD', vramGB: null, nvidia: false } }))).toBe('fast')
    expect(recommendedSubtitles(pc({ gpu: nvidia(1) }))).toBe('fast')
  })

  it('la elección de la persona manda, y la máxima no usa una gráfica pequeña', () => {
    const info = pc({ gpu: nvidia(2) })
    expect(resolveSubtitles(info, 'max')).toBe('max')
    expect(usesGpu(info, 'max')).toBe(false)
    expect(resolveSubtitles(info, 'auto')).toBe('balanced')
  })

  it('reparte los hilos sin pasarse y estima más tiempo con menos núcleos', () => {
    expect([computeThreads(2), computeThreads(12), computeThreads(64)]).toEqual([2, 6, 8])
    expect(cpuMinutes(pc(), 'fast')).toBe(2)
    expect(cpuMinutes(pc({ threads: 4 }), 'fast')).toBe(5)
    expect(cpuMinutes(pc(), 'max')).toBeGreaterThan(cpuMinutes(pc(), 'balanced'))
  })
})

describe('qué funciona en cada equipo', () => {
  it('un equipo grande lo hace todo', () => {
    expect(Object.values(status(pc({ gpu: nvidia(8) })))).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok'])
  })

  it('con 8 GB y sin gráfica: sin fondo en máxima y separar voces lento', () => {
    expect(status(pc({ ramGB: 7.8, threads: 8 }))).toMatchObject({ editor: 'ok', subtitles: 'ok', voices: 'slow', cutout: 'limited' })
  })

  it('un equipo muy justo avisa de lo que no puede', () => {
    expect(status(pc({ ramGB: 3, threads: 2 }))).toMatchObject({ editor: 'slow', subtitles: 'no', voices: 'no', cutout: 'no', chat: 'ok' })
  })
})
