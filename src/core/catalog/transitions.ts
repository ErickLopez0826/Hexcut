/** Transiciones: las propias de Hexcut y las de gl-transitions (MIT/BSD). */
import gl from './gl-transitions.json' with { type: 'json' }
import names from './transition-names.json' with { type: 'json' }

export interface TransitionInfo {
  id: string
  name: string
  category: string
}

const BUILTIN: TransitionInfo[] = [
  { id: 'fade', name: 'Fundido', category: 'Básicas' },
  { id: 'dissolve', name: 'Disolver', category: 'Básicas' },
  { id: 'slide-left', name: 'Deslizar a la izquierda', category: 'Básicas' },
  { id: 'slide-up', name: 'Deslizar arriba', category: 'Básicas' },
  { id: 'wipe', name: 'Barrido', category: 'Básicas' },
  { id: 'zoom', name: 'Zoom', category: 'Básicas' },
  { id: 'hex', name: 'Hexágono', category: 'Básicas' }
]

/** La primera regla cuyas etiquetas coincidan decide la categoría. */
const CATEGORIES: [string, string[]][] = [
  ['Glitch y digital', ['glitch', 'digital', 'codec', 'corruption']],
  ['3D', ['3d', 'flip', 'fold', 'rotate']],
  ['Luz', ['light', 'glow', 'neon', 'rays', 'bloom', 'electricity']],
  ['Líquidas y orgánicas', ['liquid', 'water', 'fluid', 'organic', 'smoke']],
  ['Retro y cine', ['retro', 'film', 'paper']],
  ['Zoom y lente', ['zoom', 'lens', 'distort']],
  ['Barridos', ['wipe', 'iris', 'reveal']],
  ['Deslizamientos', ['slide', 'directional', 'split']],
  ['Formas', ['shape', 'shapes', 'grid', 'tiles', 'geometric', 'circle', 'stripes']],
  ['Fundidos', ['dissolve', 'blend', 'fade', 'color']]
]

const translated = names as Record<string, string>
const spaced = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2')

export const GL_PREFIX = 'gl:'

export const TRANSITION_CATALOG: TransitionInfo[] = [
  ...BUILTIN,
  ...gl.map((t) => ({
    id: GL_PREFIX + t.name,
    name: translated[t.name] ?? spaced(t.name),
    category: CATEGORIES.find(([, tags]) => tags.some((tag) => t.tags.includes(tag)))?.[0] ?? 'Creativas'
  }))
]

const ids = new Set(TRANSITION_CATALOG.map((t) => t.id))
export const isTransition = (id: string) => ids.has(id)
export const transitionName = (id: string) => TRANSITION_CATALOG.find((t) => t.id === id)?.name ?? id

export const glParams = (name: string) => gl.find((t) => t.name === name)
