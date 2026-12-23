import { describe, expect, it } from 'vitest'
import { Editor } from '../src/core/editor.ts'
import { softLimit } from '../src/core/evaluate.ts'
import { createProject, migrateProject, projectSchema } from '../src/core/model.ts'
import { formatClock } from '../src/core/time.ts'

describe('reloj del video', () => {
  it('cuenta 60 segundos por minuto', () => {
    expect(formatClock(0)).toBe('00:00.0')
    expect(formatClock(30)).toBe('00:30.0')
    expect(formatClock(59.99)).toBe('00:59.9')
    expect(formatClock(60)).toBe('01:00.0')
    expect(formatClock(3725.5)).toBe('1:02:05.5')
  })

  it('no adelanta el segundo siguiente', () => {
    expect(formatClock(29 / 30)).toBe('00:00.9')
  })
})

describe('volumen general', () => {
  it('se cambia y se deshace', () => {
    const editor = new Editor()
    expect(editor.project.settings.volume).toBe(1)
    editor.execute('project.settings', { volume: 0.5 })
    expect(editor.project.settings.volume).toBe(0.5)
    editor.undo()
    expect(editor.project.settings.volume).toBe(1)
    expect(() => editor.execute('project.settings', { volume: 3 })).toThrow()
  })

  it('los proyectos anteriores se abren al 100 %', () => {
    const old = createProject() as unknown as { settings: Record<string, unknown> }
    delete old.settings['volume']
    expect(projectSchema.parse(migrateProject(old)).settings.volume).toBe(1)
  })

  it('el limitador no toca lo normal y nunca pasa del máximo', () => {
    expect(softLimit(0.5)).toBe(0.5)
    expect(softLimit(-0.8)).toBe(-0.8)
    expect(softLimit(3)).toBeLessThanOrEqual(1)
    expect(softLimit(-3)).toBeGreaterThanOrEqual(-1)
    expect(softLimit(1)).toBeGreaterThan(softLimit(0.9))
  })
})
