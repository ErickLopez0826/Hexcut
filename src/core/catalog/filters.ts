/**
 * Filtros de color. Cada uno es una receta que interpreta el mismo sombreador,
 * así que añadir un filtro es añadir una línea aquí.
 */
export type Rgb = [number, number, number]

export interface FilterRecipe {
  id: string
  name: string
  category: string
  /** -1..1 */
  brightness?: number
  contrast?: number
  saturation?: number
  /** Giro del tono en grados. */
  hue?: number
  /** Multiplicador por canal. */
  gain?: Rgb
  /** 0 = color, 1 = blanco y negro. */
  mono?: number
  /** Tinte aplicado sobre la parte en blanco y negro. */
  tone?: Rgb
  /** Color que se suma a las sombras y a las luces. */
  shadows?: Rgb
  highlights?: Rgb
  /** Levanta los negros (aspecto lavado). */
  lift?: number
  /** >1 aclara los medios tonos, <1 los oscurece. */
  gamma?: number
  /** 0..1, oscurece las esquinas. */
  vignette?: number
}

type Extra = Omit<FilterRecipe, 'id' | 'name' | 'category'>
const group = (category: string, rows: [string, string, Extra][]) =>
  rows.map(([id, name, recipe]) => ({ id, name, category, ...recipe }))

export const FILTER_CATALOG: FilterRecipe[] = [
  { id: 'none', name: 'Original', category: 'Básicos' },
  ...group('Básicos', [
    ['vivid', 'Intenso', { saturation: 0.45, contrast: 0.1 }],
    ['soft', 'Suave', { contrast: -0.14, saturation: -0.05, lift: 0.04 }],
    ['punch', 'Impacto', { contrast: 0.28, saturation: 0.2 }],
    ['bright', 'Luminoso', { gamma: 1.22, saturation: 0.08 }],
    ['deep', 'Profundo', { gamma: 0.84, contrast: 0.12, saturation: 0.1 }],
    ['matte', 'Mate', { lift: 0.09, contrast: -0.06, saturation: -0.1 }],
    ['crisp', 'Nítido', { contrast: 0.18, brightness: 0.02, saturation: 0.06 }],
    ['muted', 'Apagado', { saturation: -0.4, contrast: -0.04 }]
  ]),
  ...group('Cine', [
    ['cinema', 'Cine', { contrast: 0.12, shadows: [-0.05, 0.02, 0.07], highlights: [0.07, 0.01, -0.06] }],
    ['teal-orange', 'Turquesa y naranja', { contrast: 0.16, saturation: 0.1, shadows: [-0.08, 0.03, 0.1], highlights: [0.11, 0.03, -0.09] }],
    ['blockbuster', 'Taquillazo', { contrast: 0.26, gamma: 0.92, shadows: [-0.06, 0, 0.09], highlights: [0.09, 0.02, -0.05], vignette: 0.3 }],
    ['noir-blue', 'Noche azul', { brightness: -0.06, saturation: -0.25, gain: [0.86, 0.97, 1.18], contrast: 0.1 }],
    ['thriller', 'Suspenso', { saturation: -0.3, contrast: 0.22, shadows: [-0.03, 0.05, 0.02], gamma: 0.9 }],
    ['desert-film', 'Desierto', { saturation: -0.08, gain: [1.14, 1.01, 0.82], contrast: 0.14, lift: 0.03 }],
    ['bleach', 'Sin blanqueo', { saturation: -0.55, contrast: 0.34 }],
    ['matrix', 'Verde digital', { saturation: -0.35, gain: [0.86, 1.14, 0.9], contrast: 0.18 }],
    ['drama', 'Drama', { contrast: 0.3, saturation: -0.15, gamma: 0.88, vignette: 0.45 }],
    ['romance', 'Romance', { gain: [1.09, 0.98, 1.0], lift: 0.05, contrast: -0.06, highlights: [0.05, 0.0, 0.03] }],
    ['epic', 'Épico', { contrast: 0.2, saturation: 0.18, highlights: [0.08, 0.04, -0.06], vignette: 0.35 }],
    ['indie', 'Independiente', { lift: 0.1, saturation: -0.18, shadows: [0, 0.03, 0.05], highlights: [0.04, 0.02, -0.02] }]
  ]),
  ...group('Retrato', [
    ['warm-skin', 'Piel cálida', { gain: [1.06, 1.0, 0.94], gamma: 1.08, saturation: 0.04 }],
    ['porcelain', 'Porcelana', { gamma: 1.2, saturation: -0.14, contrast: -0.05, highlights: [0.02, 0.02, 0.04] }],
    ['peach', 'Melocotón', { highlights: [0.08, 0.02, -0.01], gamma: 1.1, lift: 0.03 }],
    ['rose', 'Rosado', { gain: [1.08, 0.97, 1.03], gamma: 1.06 }],
    ['golden-skin', 'Bronceado', { gain: [1.1, 1.0, 0.86], contrast: 0.1, saturation: 0.1 }],
    ['fresh', 'Fresco', { gamma: 1.12, gain: [0.98, 1.02, 1.04], saturation: 0.12 }],
    ['studio', 'Estudio', { contrast: 0.12, gamma: 1.05, vignette: 0.25 }],
    ['cream', 'Crema', { lift: 0.07, gain: [1.05, 1.02, 0.95], contrast: -0.1 }]
  ]),
  ...group('Paisaje', [
    ['nature', 'Naturaleza', { saturation: 0.22, gain: [0.98, 1.06, 0.97], contrast: 0.08 }],
    ['forest', 'Bosque', { gain: [0.93, 1.05, 0.93], contrast: 0.14, gamma: 0.93, shadows: [-0.02, 0.03, 0] }],
    ['ocean', 'Océano', { gain: [0.92, 1.02, 1.14], saturation: 0.2, contrast: 0.08 }],
    ['sky', 'Cielo', { highlights: [-0.03, 0.01, 0.08], saturation: 0.18, gamma: 1.05 }],
    ['sunset', 'Atardecer', { gain: [1.18, 0.99, 0.82], saturation: 0.2, contrast: 0.1, shadows: [0.05, -0.02, 0.04] }],
    ['dawn', 'Amanecer', { gamma: 1.1, highlights: [0.1, 0.03, 0.0], shadows: [0.02, 0, 0.06] }],
    ['autumn', 'Otoño', { hue: -10, gain: [1.12, 0.98, 0.84], saturation: 0.15, contrast: 0.08 }],
    ['winter', 'Invierno', { saturation: -0.25, gain: [0.93, 1.0, 1.12], gamma: 1.12, lift: 0.03 }],
    ['city', 'Ciudad', { contrast: 0.2, saturation: -0.08, shadows: [-0.02, 0, 0.05] }],
    ['food', 'Comida', { saturation: 0.34, gain: [1.07, 1.02, 0.93], gamma: 1.08, contrast: 0.08 }]
  ]),
  ...group('Vintage', [
    ['vintage', 'Vintage', { mono: 0.5, tone: [1.15, 1.0, 0.82], gain: [0.85, 0.85, 0.85], lift: 0.08 }],
    ['sepia', 'Sepia', { mono: 1, tone: [1.2, 1.0, 0.78] }],
    ['polaroid', 'Instantánea', { lift: 0.1, contrast: -0.08, gain: [1.06, 1.03, 0.92], shadows: [0, 0.03, 0.06] }],
    ['film-70', 'Años 70', { gain: [1.12, 1.0, 0.78], lift: 0.06, saturation: -0.1, vignette: 0.35 }],
    ['film-80', 'Años 80', { saturation: 0.25, shadows: [0.07, -0.02, 0.1], highlights: [0.06, 0.02, -0.04], lift: 0.04 }],
    ['film-90', 'Años 90', { contrast: -0.05, saturation: -0.12, shadows: [-0.02, 0.05, 0.04], lift: 0.05 }],
    ['faded', 'Desteñido', { lift: 0.16, saturation: -0.3, contrast: -0.12 }],
    ['super8', 'Súper 8', { gain: [1.14, 1.0, 0.8], contrast: 0.12, lift: 0.05, vignette: 0.6 }],
    ['old-photo', 'Foto antigua', { mono: 1, tone: [1.12, 1.0, 0.85], lift: 0.1, contrast: -0.1, vignette: 0.5 }],
    ['chrome', 'Cromo', { contrast: 0.2, saturation: 0.12, shadows: [0, 0.02, 0.06], highlights: [0.05, 0.03, 0] }]
  ]),
  ...group('Blanco y negro', [
    ['bw', 'Blanco y negro', { mono: 1 }],
    ['noir', 'Negro intenso', { mono: 1, contrast: 0.42, gamma: 0.86, vignette: 0.4 }],
    ['silver', 'Plata', { mono: 1, gamma: 1.14, contrast: 0.12 }],
    ['fog', 'Niebla', { mono: 1, lift: 0.16, contrast: -0.2 }],
    ['ink', 'Tinta', { mono: 1, contrast: 0.7 }],
    ['cold-bw', 'B/N frío', { mono: 1, tone: [0.92, 0.99, 1.14], contrast: 0.1 }],
    ['warm-bw', 'B/N cálido', { mono: 1, tone: [1.1, 1.0, 0.9], contrast: 0.08 }]
  ]),
  ...group('Cálidos y fríos', [
    ['warm', 'Cálido', { gain: [1.13, 1.02, 0.86] }],
    ['cool', 'Frío', { gain: [0.9, 1.0, 1.14] }],
    ['honey', 'Miel', { gain: [1.18, 1.05, 0.78], gamma: 1.05 }],
    ['ember', 'Brasa', { gain: [1.24, 0.94, 0.8], contrast: 0.14 }],
    ['ice', 'Hielo', { gain: [0.84, 1.02, 1.22], gamma: 1.08, saturation: -0.1 }],
    ['moon', 'Luna', { saturation: -0.45, gain: [0.9, 0.98, 1.15], brightness: -0.04 }],
    ['lavender', 'Lavanda', { gain: [1.04, 0.96, 1.14], lift: 0.05 }],
    ['mint', 'Menta', { gain: [0.93, 1.09, 1.03], lift: 0.04, gamma: 1.06 }]
  ]),
  ...group('Creativos', [
    ['neon', 'Neón', { saturation: 0.8, contrast: 0.22, shadows: [0.08, -0.05, 0.14] }],
    ['cyberpunk', 'Ciberpunk', { saturation: 0.35, contrast: 0.2, shadows: [0.06, -0.06, 0.18], highlights: [-0.08, 0.08, 0.1] }],
    ['vaporwave', 'Vaporwave', { hue: -18, shadows: [0.1, -0.02, 0.16], highlights: [0.08, -0.02, 0.1], lift: 0.06 }],
    ['acid', 'Ácido', { hue: 55, saturation: 0.6, contrast: 0.15 }],
    ['alien', 'Alienígena', { hue: 115, saturation: 0.2 }],
    ['swap', 'Mundo al revés', { hue: 180 }],
    ['candy', 'Caramelo', { saturation: 0.45, gamma: 1.18, gain: [1.07, 0.98, 1.08] }],
    ['duotone-violet', 'Duotono violeta', { mono: 1, shadows: [0.1, -0.08, 0.28], highlights: [0.12, -0.02, 0.02] }],
    ['duotone-green', 'Duotono verde', { mono: 1, shadows: [-0.06, 0.12, 0.1], highlights: [-0.04, 0.08, -0.1] }],
    ['duotone-red', 'Duotono rojo', { mono: 1, shadows: [0.2, -0.06, -0.02], highlights: [0.1, -0.04, -0.08] }]
  ])
]

const byId = new Map(FILTER_CATALOG.map((f) => [f.id, f]))
export const isFilter = (id: string) => byId.has(id)
export const filterRecipe = (id: string) => byId.get(id) ?? FILTER_CATALOG[0]!
