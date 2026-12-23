/** Efectos apilables. La implementación de cada id está en renderer/engine/effects.ts. */
export interface EffectInfo {
  id: string
  name: string
  category: string
  /** Cambia con el tiempo aunque la imagen esté quieta. */
  animated?: boolean
}

const group = (category: string, rows: [string, string, boolean?][]): EffectInfo[] =>
  rows.map(([id, name, animated]) => ({ id, name, category, ...(animated && { animated }) }))

export const EFFECT_CATALOG: EffectInfo[] = [
  ...group('Desenfoque', [
    ['blur', 'Desenfoque'],
    ['motion-blur', 'Desenfoque de movimiento'],
    ['zoom-blur', 'Desenfoque de zoom'],
    ['radial-blur', 'Desenfoque giratorio'],
    ['tilt-shift', 'Maqueta'],
    ['focus-pull', 'Enfoque progresivo', true]
  ]),
  ...group('Retro', [
    ['old-film', 'Película antigua', true],
    ['crt', 'Televisor de tubo', true],
    ['noise', 'Grano', true],
    ['pixelate', 'Pixelado'],
    ['dot', 'Semitono'],
    ['cross-hatch', 'Plumilla'],
    ['ascii', 'Letras ASCII']
  ]),
  ...group('Glitch', [
    ['glitch', 'Glitch', true],
    ['rgb-split', 'Separación RGB'],
    ['rgb-pulse', 'Pulso RGB', true],
    ['simplex', 'Interferencia', true]
  ]),
  ...group('Luz', [
    ['bloom', 'Resplandor suave'],
    ['glow-bloom', 'Resplandor intenso'],
    ['godray', 'Rayos de luz', true],
    ['flash', 'Destello', true],
    ['vignette', 'Viñeta']
  ]),
  ...group('Deformación', [
    ['shockwave', 'Onda expansiva', true],
    ['twist', 'Remolino'],
    ['bulge', 'Ojo de pez'],
    ['pinch', 'Pellizco'],
    ['reflection', 'Reflejo en agua', true],
    ['wobble', 'Gelatina', true]
  ]),
  ...group('Artístico', [
    ['emboss', 'Relieve'],
    ['outline', 'Contorno'],
    ['shadow', 'Sombra proyectada'],
    ['invert', 'Negativo'],
    ['posterize', 'Póster'],
    ['shake', 'Cámara en mano', true]
  ])
]

const ids = new Set(EFFECT_CATALOG.map((e) => e.id))
export const isEffect = (id: string) => ids.has(id)
export const effectName = (id: string) => EFFECT_CATALOG.find((e) => e.id === id)?.name ?? id
