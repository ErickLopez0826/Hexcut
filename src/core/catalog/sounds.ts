/** Efectos de sonido incluidos (CC0). El listado lo genera `node scripts/sounds.mjs`. */
import list from './sounds.json' with { type: 'json' }

export interface Sound {
  id: string
  category: string
  name: string
  /** Segundos. */
  duration: number
  source: string
}

export const SOUND_CATALOG: Sound[] = list

export const SOUND_CATEGORIES: string[] = [...new Set(list.map((s) => s.category))]

export const findSound = (id: string) => SOUND_CATALOG.find((s) => s.id === id)
