/**
 * Lo que la IA puede tocar y la huella de lo que ha tocado. Se comprueba comparando el
 * proyecto antes y después de cada cambio, así ningún comando (ni deshacer) se lo salta.
 */
import type { Draft } from 'immer'
import { CommandError } from './commands.ts'
import type { Clip, Project, Track } from './model.ts'

/** Nombre de cada cosa que se le puede cambiar a un clip, tal como se le muestra a la persona. */
const CLIP_ASPECTS: Partial<Record<keyof Clip, string>> = {
  start: 'movido',
  duration: 'recorte',
  sourceIn: 'recorte',
  speed: 'velocidad',
  fit: 'encuadre',
  transform: 'posición y tamaño',
  crop: 'recorte de imagen',
  color: 'color',
  filter: 'filtro',
  filterAmount: 'filtro',
  effects: 'efectos',
  animation: 'animación',
  keyframes: 'animación',
  chroma: 'pantalla verde',
  volume: 'sonido',
  muted: 'sonido',
  fadeIn: 'sonido',
  fadeOut: 'sonido',
  text: 'texto',
  transition: 'transición',
  assetId: 'material'
}

const TRACK_ASPECTS: Partial<Record<keyof Track, string>> = { muted: 'silencio', hidden: 'visibilidad', name: 'nombre' }

export const CREATED = 'creado'
const CUT = 'corte'
/** Cortan y desplazan medio proyecto: lo que solo se corre de sitio no cuenta como editado. */
const RIPPLES: ReadonlySet<string> = new Set(['timeline.removeRanges', 'timeline.closeGaps'])
const CUTS: ReadonlySet<string> = new Set(['timeline.removeRanges', 'clip.split'])

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
/** Sin la huella de la IA, que no es parte del contenido. */
const content = (clip: Clip) => ({ ...clip, ai: undefined })

export const isProtected = (project: Project, clipId: string) =>
  project.tracks.some((t) => t.clips.some((c) => c.id === clipId && (t.aiLock || c.aiLock)))

const trackError = (track: Track) =>
  new CommandError(
    `La pista "${track.name}" está protegida de la IA: no se puede cambiar. No lo intentes de otra forma; dile al usuario que quite la protección si quiere ese cambio.`
  )

const clipError = (clip: Clip) =>
  new CommandError(
    `El clip "${clip.name}" (${clip.id}) está protegido de la IA: no se puede cambiar, mover ni borrar. No lo intentes de otra forma; dile al usuario que quite la protección si quiere ese cambio.`
  )

/** Para avisar antes de un proceso largo (quitar fondo, separar voces) en vez de al final. */
export function assertAiMayEdit(project: Project, clipIds: string[]) {
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (!clipIds.includes(clip.id)) continue
      if (track.aiLock) throw trackError(track)
      if (clip.aiLock) throw clipError(clip)
    }
  }
}

/** Ids de las pistas que se dibujan por debajo de `track`, de entre las que siguen existiendo. */
function below(project: Project, track: Track, survivors: ReadonlySet<string>) {
  return project.tracks
    .slice(0, project.tracks.findIndex((t) => t.id === track.id))
    .filter((t) => t.kind === track.kind && survivors.has(t.id))
    .map((t) => t.id)
    .sort()
}

/** Lanza si el cambio de `before` a `after` toca algo protegido. */
export function assertAiAllowed(before: Project, after: Project) {
  const previous = new Set(before.tracks.map((t) => t.id))
  const next = new Set(after.tracks.map((t) => t.id))
  const survivors = new Set([...previous].filter((id) => next.has(id)))

  for (const track of before.tracks) {
    const guarded = track.clips.filter((c) => c.aiLock)
    if (!track.aiLock && !guarded.length) continue
    const now = after.tracks.find((t) => t.id === track.id)
    if (!now) throw track.aiLock ? trackError(track) : clipError(guarded[0]!)

    if (track.aiLock) {
      const snapshot = (t: Track) => ({ ...t, ai: undefined, clips: t.clips.map(content) })
      if (!same(snapshot(track), snapshot(now))) throw trackError(track)
    }
    for (const clip of guarded) {
      const found = now.clips.find((c) => c.id === clip.id)
      // Silenciar u ocultar su pista también lo cambia.
      if (!found || !same(content(clip), content(found)) || now.muted !== track.muted || now.hidden !== track.hidden) {
        throw clipError(clip)
      }
    }
    // Cambiar el orden de las capas altera lo que tapa a qué.
    if (!same(below(before, track, survivors), below(after, track, survivors))) {
      throw track.aiLock ? trackError(track) : clipError(guarded[0]!)
    }
  }
}

function changedAspects<T>(before: T, after: T, names: Partial<Record<keyof T, string>>) {
  const found = new Set<string>()
  for (const [key, label] of Object.entries(names) as [keyof T, string][]) {
    if (!same(before[key], after[key])) found.add(label)
  }
  return found
}

function index(project: Project) {
  return new Map(project.tracks.flatMap((t) => t.clips.map((c) => [c.id, { clip: c, trackId: t.id }] as const)))
}

/** Apunta en cada elemento lo que la IA acaba de hacerle. */
export function markAiEdits(before: Project, draft: Draft<Project>, command: string) {
  const old = index(before)
  for (const track of draft.tracks) {
    const oldTrack = before.tracks.find((t) => t.id === track.id)
    if (oldTrack) {
      const aspects = changedAspects<Track>(oldTrack, track as Track, TRACK_ASPECTS)
      if (aspects.size) track.ai = [...new Set([...(track.ai ?? []), ...aspects])]
    }
    for (const clip of track.clips) {
      const prior = old.get(clip.id)
      let aspects: Set<string>
      if (!prior) {
        // Una copia hecha por la IA no hereda la protección del original.
        delete clip.aiLock
        aspects = new Set([CUTS.has(command) ? CUT : CREATED])
      } else {
        aspects = changedAspects<Clip>(prior.clip, clip as Clip, CLIP_ASPECTS)
        if (prior.trackId !== track.id) aspects.add('movido')
        if (RIPPLES.has(command)) aspects.delete('movido')
        if (CUTS.has(command) && aspects.delete('recorte')) aspects.add(CUT)
      }
      if (aspects.size) clip.ai = [...new Set([...(clip.ai ?? []), ...aspects])]
    }
  }
}

/** Lo que una persona vuelve a cambiar deja de ser obra de la IA. */
export function unmarkHumanEdits(before: Project, draft: Draft<Project>) {
  const old = index(before)
  for (const track of draft.tracks) {
    const oldTrack = before.tracks.find((t) => t.id === track.id)
    if (track.ai && oldTrack) {
      const aspects = changedAspects<Track>(oldTrack, track as Track, TRACK_ASPECTS)
      const left = track.ai.filter((a) => !aspects.has(a))
      if (left.length !== track.ai.length) track.ai = left.length ? left : undefined
    }
    for (const clip of track.clips) {
      const prior = old.get(clip.id)
      if (!clip.ai || !prior) continue
      const aspects = changedAspects<Clip>(prior.clip, clip as Clip, CLIP_ASPECTS)
      if (prior.trackId !== track.id) aspects.add('movido')
      if (aspects.has('recorte')) aspects.add(CUT)
      const left = clip.ai.filter((a) => !aspects.has(a))
      if (left.length !== clip.ai.length) clip.ai = left.length ? left : undefined
    }
  }
}
