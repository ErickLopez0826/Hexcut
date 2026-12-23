/**
 * Catálogo de comandos. TODA modificación del proyecto pasa por aquí: botones,
 * atajos y herramientas de la IA ejecutan estas mismas definiciones.
 */
import { z } from 'zod'
import type { Draft } from 'immer'
import {
  EPS,
  FITS,
  FORMATS,
  FORMAT_IDS,
  EASINGS,
  KEYFRAME_PROPS,
  animationSchema,
  assetSchema,
  chromaSchema,
  clipEnd,
  colorSchema,
  createClip,
  createProject,
  createTrack,
  cropSchema,
  defaultText,
  effectSchema,
  migrateProject,
  keyframeSchema,
  newId,
  projectSchema,
  textSchema,
  transformSchema,
  transitionSchema,
  type Clip,
  type Project,
  type Track
} from './model.ts'
import { isFilter } from './catalog/filters.ts'
import { sampleKeyframes } from './evaluate.ts'
import { MOTION_PROPS, easingAt, motionPoints, poseAt, upsert } from './motion.ts'

export class CommandError extends Error {
  override name = 'CommandError'
}

export interface CommandResult {
  /** Ids de clips, pistas o recursos afectados (la interfaz los resalta). */
  changed: string[]
  [extra: string]: unknown
}

export interface CommandDef<S extends z.ZodObject = z.ZodObject> {
  name: string
  title: string
  description: string
  params: S
  run(draft: Draft<Project>, params: z.output<S>): CommandResult
}

const define = <S extends z.ZodObject>(def: CommandDef<S>) => def

const time = z.number().min(0).describe('Tiempo en segundos')
const clipId = z.string().describe('Id del clip')

// ---------- utilidades ----------

const snap = (p: Project, t: number) => Math.round(t * p.settings.fps) / p.settings.fps
const frame = (p: Project) => 1 / p.settings.fps

function getTrack(d: Draft<Project>, id: string): Draft<Track> {
  const track = d.tracks.find((t) => t.id === id)
  if (!track) {
    throw new CommandError(
      `No existe la pista "${id}". Pistas: ${d.tracks.map((t) => `${t.id} (${t.name})`).join(', ')}`
    )
  }
  return track
}

function getClip(d: Draft<Project>, id: string): { clip: Draft<Clip>; track: Draft<Track> } {
  for (const track of d.tracks) {
    const clip = track.clips.find((c) => c.id === id)
    if (clip) {
      if (track.locked) throw new CommandError(`La pista "${track.name}" está bloqueada`)
      return { clip, track }
    }
  }
  throw new CommandError(`No existe el clip "${id}"`)
}

const overlaps = (track: Track, start: number, duration: number, ignore?: string) =>
  track.clips.some(
    (c) => c.id !== ignore && start < clipEnd(c) - EPS && start + duration > c.start + EPS
  )

/** Pista libre del tipo pedido; crea una nueva encima si todas están ocupadas. */
function freeTrack(d: Draft<Project>, kind: Track['kind'], start: number, duration: number): Draft<Track> {
  const found = d.tracks.find((t) => t.kind === kind && !t.locked && !overlaps(t, start, duration))
  if (found) return found
  const count = d.tracks.filter((t) => t.kind === kind).length
  const track = createTrack(kind, `${kind === 'audio' ? 'Audio' : 'Video'} ${count + 1}`)
  if (kind === 'audio') d.tracks.unshift(track)
  else d.tracks.push(track)
  return d.tracks.find((t) => t.id === track.id)!
}

function requireFree(track: Track, start: number, duration: number, ignore?: string) {
  if (!overlaps(track, start, duration, ignore)) return
  const busy = track.clips
    .filter((c) => c.id !== ignore)
    .map((c) => `${c.id} [${c.start.toFixed(2)}–${clipEnd(c).toFixed(2)}]`)
    .join(', ')
  throw new CommandError(
    `Ese espacio de la pista "${track.name}" está ocupado. Clips: ${busy}. Elige otro tiempo u otra pista.`
  )
}

const kindForTrack = (kind: Clip['kind']): Track['kind'] => (kind === 'audio' ? 'audio' : 'visual')

/** Duración máxima que admite el material original, en segundos de línea de tiempo. */
function maxDuration(d: Project, clip: Clip, sourceIn = clip.sourceIn, speed = clip.speed) {
  if (clip.kind !== 'video' && clip.kind !== 'audio') return Infinity
  const asset = d.assets.find((a) => a.id === clip.assetId)
  return asset ? (asset.duration - sourceIn) / speed : Infinity
}

/** Recorta un clip a [from, to] de la línea de tiempo. Devuelve una copia. */
function slice(clip: Clip, from: number, to: number): Clip {
  const offset = from - clip.start
  const duration = to - from
  const copy: Clip = structuredClone(clip)
  copy.start = from
  copy.duration = duration
  if (clip.kind === 'video' || clip.kind === 'audio') copy.sourceIn = clip.sourceIn + offset * clip.speed
  if (offset > EPS) {
    copy.fadeIn = 0
    copy.transition = null
    if (copy.animation) copy.animation.in = null
  }
  if (to < clipEnd(clip) - EPS) {
    copy.fadeOut = 0
    if (copy.animation) copy.animation.out = null
  }
  for (const prop of KEYFRAME_PROPS) {
    const points = clip.keyframes[prop]
    if (!points?.length) continue
    const inside = points
      .filter((k) => k.time > offset + EPS && k.time < offset + duration - EPS)
      .map((k) => ({ ...k, time: k.time - offset }))
    // Puntos en los bordes para que la animación conserve sus valores tras el corte.
    const before = points.filter((k) => k.time <= offset + EPS).at(-1)
    if (before) inside.unshift({ time: 0, value: sampleKeyframes(points, offset), easing: before.easing })
    if (points.some((k) => k.time >= offset + duration - EPS)) {
      inside.push({ time: duration, value: sampleKeyframes(points, offset + duration), easing: 'linear' })
    }
    copy.keyframes[prop] = inside
  }
  copy.fadeIn = Math.min(copy.fadeIn, duration)
  copy.fadeOut = Math.min(copy.fadeOut, duration)
  return copy
}

/** Clon sin proxies de immer, necesario para structuredClone. */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** Quita los rangos [a,b] de la línea de tiempo en las pistas dadas. */
function removeRanges(
  d: Draft<Project>,
  ranges: { start: number; end: number }[],
  ripple: boolean,
  trackIds?: string[]
): string[] {
  const merged: { start: number; end: number }[] = []
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const start = snap(d, r.start)
    const end = snap(d, r.end)
    if (end - start < EPS) continue
    const last = merged.at(-1)
    if (last && start <= last.end + EPS) last.end = Math.max(last.end, end)
    else merged.push({ start, end })
  }
  if (!merged.length) throw new CommandError('No hay ningún rango válido que quitar')

  const changed = new Set<string>()
  const targets = d.tracks.filter((t) => !t.locked && (!trackIds || trackIds.includes(t.id)))
  // De atrás hacia delante para que los rangos anteriores no se desplacen.
  for (const { start, end } of merged.reverse()) {
    const length = end - start
    for (const track of targets) {
      const next: Clip[] = []
      for (const clip of plain(track.clips) as Clip[]) {
        const a = clip.start
        const b = clipEnd(clip)
        if (b <= start + EPS) next.push(clip)
        else if (a >= end - EPS) {
          if (ripple) {
            clip.start = snap(d, a - length)
            changed.add(clip.id)
          }
          next.push(clip)
        } else {
          changed.add(clip.id)
          const hasLeft = a < start - EPS
          if (hasLeft) next.push(slice(clip, a, start))
          if (b > end + EPS) {
            const right = slice(clip, end, b)
            if (hasLeft) right.id = newId('clip')
            if (ripple) right.start = start
            changed.add(right.id)
            next.push(right)
          }
        }
      }
      track.clips = next
    }
    // Los marcadores solo se mueven si se recorta la línea de tiempo entera.
    if (ripple && !trackIds) {
      d.markers = d.markers.filter((m) => m.time < start - EPS || m.time >= end - EPS)
      for (const m of d.markers) if (m.time >= end - EPS) m.time = snap(d, m.time - length)
    }
  }
  return [...changed]
}

// ---------- proyecto ----------

const projectNew = define({
  name: 'project.new',
  title: 'Proyecto nuevo',
  description: 'Empieza un proyecto vacío. El que estaba abierto se conserva en la biblioteca.',
  params: z.object({ name: z.string().optional(), format: z.enum(FORMAT_IDS).optional() }),
  run(d, p) {
    Object.assign(d, createProject(p.name, p.format))
    return { changed: [] }
  }
})

const projectLoad = define({
  name: 'project.load',
  title: 'Abrir proyecto',
  description: 'Reemplaza el proyecto actual por el contenido dado (formato de archivo .hexcut).',
  params: z.object({ project: z.preprocess(migrateProject, projectSchema) }),
  run(d, p) {
    Object.assign(d, p.project)
    return { changed: [] }
  }
})

const projectSettings = define({
  name: 'project.settings',
  title: 'Ajustes del proyecto',
  description:
    'Cambia nombre, formato (youtube 16:9, reels = Reels y TikTok 9:16, square, portrait), fps, color de fondo o el volumen general.',
  params: z.object({
    name: z.string().min(1).optional(),
    format: z.enum(FORMAT_IDS).optional(),
    fps: z.number().int().min(1).max(120).optional(),
    background: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    volume: z.number().min(0).max(2).optional().describe('Volumen de todo el video a la vez: 1 = original, 0.5 = la mitad de fuerte, 2 = el doble'),
    fit: z
      .enum(FITS)
      .optional()
      .describe('Al cambiar de formato, cómo encajar videos e imágenes (blur = fondo difuminado)')
  }),
  run(d, p) {
    if (p.name) d.name = p.name
    if (p.fps) d.settings.fps = p.fps
    if (p.background) d.settings.background = p.background
    if (p.volume !== undefined) d.settings.volume = p.volume
    if (p.format) {
      d.settings.format = p.format
      d.settings.width = FORMATS[p.format].width
      d.settings.height = FORMATS[p.format].height
    }
    const changed: string[] = []
    if (p.fit) {
      for (const t of d.tracks) {
        for (const c of t.clips) {
          if (c.kind === 'video' || c.kind === 'image') {
            c.fit = p.fit
            changed.push(c.id)
          }
        }
      }
    }
    return { changed }
  }
})

// ---------- recursos ----------

const assetAdd = define({
  name: 'asset.add',
  title: 'Añadir a la biblioteca',
  description: 'Registra un archivo ya analizado en la biblioteca. Para importar desde disco usa media.import.',
  params: z.object({ asset: assetSchema.partial({ id: true }) }),
  run(d, p) {
    const existing = d.assets.find((a) => a.path === p.asset.path)
    if (existing) return { changed: [], assetId: existing.id }
    const id = p.asset.id ?? newId('asset')
    d.assets.push({ ...p.asset, id })
    return { changed: [id], assetId: id }
  }
})

const assetRemove = define({
  name: 'asset.remove',
  title: 'Quitar de la biblioteca',
  description: 'Quita un recurso y todos los clips que lo usan.',
  params: z.object({ assetId: z.string() }),
  run(d, p) {
    if (!d.assets.some((a) => a.id === p.assetId)) throw new CommandError(`No existe el recurso "${p.assetId}"`)
    d.assets = d.assets.filter((a) => a.id !== p.assetId)
    const changed = [p.assetId]
    for (const t of d.tracks) {
      changed.push(...t.clips.filter((c) => c.assetId === p.assetId).map((c) => c.id))
      t.clips = t.clips.filter((c) => c.assetId !== p.assetId)
    }
    return { changed }
  }
})

// ---------- pistas ----------

const trackAdd = define({
  name: 'track.add',
  title: 'Añadir pista',
  description: 'Crea una pista visual (video, imagen, texto) o de audio.',
  params: z.object({ kind: z.enum(['visual', 'audio']), name: z.string().optional() }),
  run(d, p) {
    const count = d.tracks.filter((t) => t.kind === p.kind).length
    const track = createTrack(p.kind, p.name ?? `${p.kind === 'audio' ? 'Audio' : 'Video'} ${count + 1}`)
    if (p.kind === 'audio') d.tracks.unshift(track)
    else d.tracks.push(track)
    return { changed: [track.id], trackId: track.id }
  }
})

const trackRemove = define({
  name: 'track.remove',
  title: 'Quitar pista',
  description: 'Elimina una pista y sus clips.',
  params: z.object({ trackId: z.string() }),
  run(d, p) {
    const track = getTrack(d, p.trackId)
    const changed = [track.id, ...track.clips.map((c) => c.id)]
    d.tracks = d.tracks.filter((t) => t.id !== p.trackId)
    return { changed }
  }
})

const trackUpdate = define({
  name: 'track.update',
  title: 'Cambiar pista',
  description: 'Renombra, silencia, oculta, bloquea o reordena una pista (index 0 = capa del fondo).',
  params: z.object({
    trackId: z.string(),
    name: z.string().optional(),
    muted: z.boolean().optional(),
    hidden: z.boolean().optional(),
    locked: z.boolean().optional(),
    index: z.number().int().min(0).optional()
  }),
  run(d, p) {
    const track = getTrack(d, p.trackId)
    if (p.name !== undefined) track.name = p.name
    if (p.muted !== undefined) track.muted = p.muted
    if (p.hidden !== undefined) track.hidden = p.hidden
    if (p.locked !== undefined) track.locked = p.locked
    if (p.index !== undefined) {
      const from = d.tracks.findIndex((t) => t.id === p.trackId)
      const [moved] = d.tracks.splice(from, 1)
      d.tracks.splice(Math.min(p.index, d.tracks.length), 0, moved!)
    }
    return { changed: [p.trackId] }
  }
})

// ---------- clips ----------

const clipAdd = define({
  name: 'clip.add',
  title: 'Añadir clip',
  description:
    'Pone un recurso de la biblioteca en la línea de tiempo. Sin start va al final; sin trackId elige una pista libre.',
  params: z.object({
    assetId: z.string(),
    trackId: z.string().optional(),
    start: time.optional(),
    duration: z.number().positive().optional().describe('Segundos en la línea de tiempo'),
    sourceIn: z.number().min(0).optional().describe('Desde qué segundo del archivo original'),
    fit: z.enum(FITS).optional()
  }),
  run(d, p) {
    const asset = d.assets.find((a) => a.id === p.assetId)
    if (!asset) throw new CommandError(`No existe el recurso "${p.assetId}". Impórtalo primero con media.import.`)
    const kind = asset.kind
    const sourceIn = kind === 'image' ? 0 : (p.sourceIn ?? 0)
    const available = kind === 'image' ? Infinity : asset.duration - sourceIn
    if (available < frame(d) - EPS) throw new CommandError('sourceIn supera la duración del archivo')
    const duration = Math.min(available, Math.max(frame(d), p.duration ?? (kind === 'image' ? 5 : available)))
    const trackKind = kindForTrack(kind)
    const wanted = p.trackId ? getTrack(d, p.trackId) : null
    if (wanted && wanted.kind !== trackKind) {
      throw new CommandError(`Un clip de ${kind} necesita una pista de tipo ${trackKind}`)
    }
    let start: number
    if (p.start !== undefined) start = snap(d, p.start)
    else {
      const base = wanted ?? d.tracks.find((t) => t.kind === trackKind && !t.locked)
      start = base ? base.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0) : 0
    }
    const track = wanted ?? freeTrack(d, trackKind, start, duration)
    requireFree(track, start, duration)
    const clip = createClip({ kind, assetId: asset.id, name: asset.name, start, duration, sourceIn, fit: p.fit ?? 'contain' })
    track.clips.push(clip)
    return { changed: [clip.id], clipId: clip.id, trackId: track.id, start, duration }
  }
})

const clipAddText = define({
  name: 'clip.addText',
  title: 'Añadir texto',
  description: 'Crea un título o subtítulo en la línea de tiempo.',
  params: z.object({
    content: z.string().min(1),
    start: time,
    duration: z.number().positive().default(3),
    trackId: z.string().optional(),
    style: textSchema.partial().optional(),
    y: z.number().min(-1).max(1).optional().describe('Posición vertical: -0.5 arriba, 0 centro, 0.5 abajo'),
    animation: animationSchema.partial().optional()
  }),
  run(d, p) {
    const start = snap(d, p.start)
    let track: Draft<Track>
    if (p.trackId) {
      track = getTrack(d, p.trackId)
      if (track.kind !== 'visual') throw new CommandError('El texto necesita una pista visual')
      requireFree(track, start, p.duration)
    } else {
      // El texto va por encima: se busca desde la capa superior.
      const top = [...d.tracks].reverse().find((t) => t.kind === 'visual' && !t.locked && !overlaps(t, start, p.duration))
      track = top ?? freeTrack(d, 'visual', start, p.duration)
    }
    const clip = createClip({
      kind: 'text',
      name: p.content.slice(0, 40),
      start,
      duration: p.duration,
      text: { ...defaultText(p.content), ...p.style, content: p.content }
    })
    if (p.y !== undefined) clip.transform.y = p.y
    if (p.animation) clip.animation = mergeAnimation(null, p.animation)
    track.clips.push(clip)
    return { changed: [clip.id], clipId: clip.id, trackId: track.id }
  }
})

const clipMove = define({
  name: 'clip.move',
  title: 'Mover clip',
  description: 'Cambia el inicio y/o la pista de un clip.',
  params: z.object({
    clipId,
    start: time.optional(),
    trackId: z.string().optional().describe('Pista de destino; "new" crea una'),
  }),
  run(d, p) {
    const { clip, track } = getClip(d, p.clipId)
    const start = snap(d, p.start ?? clip.start)
    const kind = kindForTrack(clip.kind)
    let target: Draft<Track> = track
    if (p.trackId === 'new') {
      const count = d.tracks.filter((t) => t.kind === kind).length
      const created = createTrack(kind, `${kind === 'audio' ? 'Audio' : 'Video'} ${count + 1}`)
      if (kind === 'audio') d.tracks.unshift(created)
      else d.tracks.push(created)
      target = getTrack(d, created.id)
    } else if (p.trackId) target = getTrack(d, p.trackId)
    if (target.kind !== kind) throw new CommandError(`Este clip solo puede ir en una pista ${kind}`)
    if (target.locked) throw new CommandError(`La pista "${target.name}" está bloqueada`)
    requireFree(target, start, clip.duration, clip.id)
    const moved = plain(clip) as Clip
    moved.start = start
    const sourceId = d.tracks.find((t) => t.clips.some((c) => c.id === p.clipId))!.id
    const source = getTrack(d, sourceId)
    source.clips = source.clips.filter((c) => c.id !== p.clipId)
    getTrack(d, target.id).clips.push(moved)
    return { changed: [p.clipId], trackId: target.id }
  }
})

const timelineMoveClips = define({
  name: 'timeline.moveClips',
  title: 'Mover varios clips',
  description:
    'Desplaza varios clips a la vez conservando sus posiciones entre sí. delta en segundos (negativo = antes). trackOffset sube (+1) o baja (-1) de pista a los clips del mismo tipo que el primero de la lista.',
  params: z.object({
    clipIds: z.array(z.string()).min(1),
    delta: z.number().optional(),
    trackOffset: z.number().int().optional()
  }),
  run(d, p) {
    const ids = [...new Set(p.clipIds)]
    const picked = ids.map((id) => {
      const { clip, track } = getClip(d, id)
      return { clip: plain(clip) as Clip, trackId: track.id, kind: track.kind }
    })
    // Ninguno puede quedar antes del cero; el grupo entero frena a la vez.
    const delta = Math.max(snap(d, p.delta ?? 0), -Math.min(...picked.map((x) => x.clip.start)))
    const offset = p.trackOffset ?? 0
    const lanes = d.tracks.filter((t) => t.kind === picked[0]!.kind).map((t) => t.id)
    for (const track of d.tracks) track.clips = track.clips.filter((c) => !ids.includes(c.id))
    for (const { clip, trackId, kind } of picked) {
      const to = offset && kind === picked[0]!.kind ? lanes[lanes.indexOf(trackId) + offset] : trackId
      if (!to) throw new CommandError('No hay pista en esa dirección')
      const target = getTrack(d, to)
      if (target.locked) throw new CommandError(`La pista "${target.name}" está bloqueada`)
      clip.start = snap(d, clip.start + delta)
      requireFree(target, clip.start, clip.duration, clip.id)
      target.clips.push(clip)
    }
    return { changed: ids }
  }
})

const clipTrim = define({
  name: 'clip.trim',
  title: 'Recortar clip',
  description: 'Mueve el borde izquierdo (start) o derecho (end) de un clip, en tiempo de la línea de tiempo.',
  params: z.object({ clipId, start: time.optional(), end: time.optional() }),
  run(d, p) {
    const { clip, track } = getClip(d, p.clipId)
    const oldEnd = clipEnd(clip)
    let start = snap(d, p.start ?? clip.start)
    let end = snap(d, p.end ?? oldEnd)
    const usesSource = clip.kind === 'video' || clip.kind === 'audio'
    if (usesSource) start = Math.max(start, snap(d, clip.start - clip.sourceIn / clip.speed))
    const sourceIn = usesSource ? Math.max(0, clip.sourceIn + (start - clip.start) * clip.speed) : 0
    end = Math.min(end, start + maxDuration(d, clip as Clip, sourceIn))
    if (end - start < frame(d) - EPS) throw new CommandError('El clip quedaría vacío')
    requireFree(track, start, end - start, clip.id)
    clip.sourceIn = sourceIn
    clip.start = start
    clip.duration = end - start
    clip.fadeIn = Math.min(clip.fadeIn, clip.duration)
    clip.fadeOut = Math.min(clip.fadeOut, clip.duration)
    return { changed: [clip.id], start, end }
  }
})

const clipSplit = define({
  name: 'clip.split',
  title: 'Cortar',
  description: 'Corta en el tiempo indicado. Sin clipIds corta todos los clips que crucen ese punto.',
  params: z.object({ time, clipIds: z.array(z.string()).optional() }),
  run(d, p) {
    const at = snap(d, p.time)
    const changed: string[] = []
    const created: string[] = []
    for (const track of d.tracks) {
      if (track.locked) continue
      for (const clip of [...track.clips]) {
        if (p.clipIds && !p.clipIds.includes(clip.id)) continue
        if (at <= clip.start + EPS || at >= clipEnd(clip) - EPS) continue
        const source = plain(clip) as Clip
        const right = slice(source, at, clipEnd(source))
        right.id = newId('clip')
        const left = slice(source, source.start, at)
        track.clips.splice(track.clips.findIndex((c) => c.id === source.id), 1, left, right)
        changed.push(left.id, right.id)
        created.push(right.id)
      }
    }
    if (!changed.length) throw new CommandError(`No hay ningún clip que cortar en ${at.toFixed(2)} s`)
    return { changed, newClipIds: created }
  }
})

const clipDelete = define({
  name: 'clip.delete',
  title: 'Borrar',
  description: 'Borra clips. Con ripple=true los clips siguientes de la pista se corren para no dejar hueco.',
  params: z.object({ clipIds: z.array(z.string()).min(1), ripple: z.boolean().default(false) }),
  run(d, p) {
    for (const id of p.clipIds) getClip(d, id)
    const changed = [...p.clipIds]
    for (const track of d.tracks) {
      const removed = track.clips.filter((c) => p.clipIds.includes(c.id))
      if (!removed.length) continue
      track.clips = track.clips.filter((c) => !p.clipIds.includes(c.id))
      if (p.ripple) {
        for (const clip of track.clips) {
          const shift = removed.filter((r) => r.start < clip.start).reduce((s, r) => s + r.duration, 0)
          if (shift > EPS) {
            clip.start = snap(d, clip.start - shift)
            changed.push(clip.id)
          }
        }
      }
    }
    return { changed }
  }
})

const clipDuplicate = define({
  name: 'clip.duplicate',
  title: 'Duplicar',
  description: 'Copia un clip, por defecto justo después del original o en una pista libre.',
  params: z.object({ clipId, start: time.optional() }),
  run(d, p) {
    const { clip, track } = getClip(d, p.clipId)
    const copy = plain(clip) as Clip
    copy.id = newId('clip')
    copy.start = snap(d, p.start ?? clipEnd(clip))
    const target = overlaps(track, copy.start, copy.duration)
      ? freeTrack(d, track.kind, copy.start, copy.duration)
      : track
    target.clips.push(copy)
    return { changed: [copy.id], clipId: copy.id }
  }
})

const clipSpeed = define({
  name: 'clip.speed',
  title: 'Velocidad',
  description: 'Cambia la velocidad (2 = doble). La duración se ajusta y los clips posteriores se desplazan.',
  params: z.object({ clipId, speed: z.number().min(0.1).max(10) }),
  run(d, p) {
    const { clip, track } = getClip(d, p.clipId)
    const oldEnd = clipEnd(clip)
    const duration = Math.max(frame(d), snap(d, (clip.duration * clip.speed) / p.speed))
    const delta = duration - clip.duration
    clip.speed = p.speed
    clip.duration = duration
    clip.fadeIn = Math.min(clip.fadeIn, duration)
    clip.fadeOut = Math.min(clip.fadeOut, duration)
    const changed = [clip.id]
    for (const other of track.clips) {
      if (other.id !== clip.id && other.start >= oldEnd - EPS) {
        other.start = Math.max(0, snap(d, other.start + delta))
        changed.push(other.id)
      }
    }
    return { changed, duration }
  }
})

type Animation = NonNullable<Clip['animation']>

/** Funde los cambios con la animación actual; si no queda ninguna, devuelve null. */
function mergeAnimation(current: Animation | null, patch: Partial<Animation> | null): Animation | null {
  if (!patch) return null
  const next: Animation = { in: null, out: null, loop: null, duration: 0.6, ...current, ...patch }
  return next.in || next.out || next.loop ? next : null
}

const clipUpdate = define({
  name: 'clip.update',
  title: 'Ajustar clip',
  description:
    'Cambia propiedades de uno o varios clips: posición/escala/rotación/opacidad (transform), recorte (crop), color, filtro, encaje (fit), volumen, fundidos, texto, transición de entrada y pantalla verde (chroma). En imágenes, assetId cambia el archivo. Solo envía lo que cambie.',
  params: z.object({
    clipIds: z.array(z.string()).min(1),
    name: z.string().optional(),
    assetId: z.string().optional().describe('Otra imagen de la biblioteca para estos clips de imagen'),
    fit: z.enum(FITS).optional(),
    transform: transformSchema.partial().optional(),
    crop: cropSchema.partial().optional(),
    color: colorSchema.partial().optional(),
    filter: z.string().refine(isFilter, 'Filtro desconocido; consulta la herramienta catalog').optional(),
    filterAmount: z.number().min(0).max(1).optional().describe('Intensidad del filtro, 1 = completo'),
    effects: z.array(effectSchema).max(8).optional().describe('Reemplaza la lista de efectos; [] los quita'),
    addEffect: effectSchema.optional().describe('Añade un efecto (o cambia su intensidad) sin tocar los demás de cada clip'),
    removeEffect: z.string().optional().describe('Quita ese efecto y deja los demás'),
    animation: animationSchema.partial().nullable().optional().describe('Animación de entrada (in), salida (out) y bucle (loop)'),
    chroma: chromaSchema.nullable().optional(),
    volume: z.number().min(0).max(4).optional().describe('Cuánto se oye: 1 = original, 0.5 = la mitad de fuerte, 0.2 = fondo suave, 0 = silencio'),
    muted: z.boolean().optional(),
    fadeIn: z.number().min(0).optional(),
    fadeOut: z.number().min(0).optional(),
    text: textSchema.partial().optional(),
    transition: transitionSchema.nullable().optional()
  }),
  run(d, p) {
    for (const id of p.clipIds) {
      const { clip } = getClip(d, id)
      if (p.name !== undefined) clip.name = p.name
      if (p.assetId !== undefined) {
        const asset = d.assets.find((a) => a.id === p.assetId)
        if (!asset) throw new CommandError(`No existe el recurso "${p.assetId}"`)
        if (clip.kind !== 'image' || asset.kind !== 'image') throw new CommandError('Solo se puede cambiar el archivo de un clip de imagen')
        clip.assetId = asset.id
      }
      if (p.fit) clip.fit = p.fit
      if (p.transform) Object.assign(clip.transform, p.transform)
      if (p.crop) {
        Object.assign(clip.crop, p.crop)
        const { left, top, right, bottom } = clip.crop
        if (left + right > 0.95 || top + bottom > 0.95) throw new CommandError('El recorte no deja nada visible')
      }
      // Con varios clips seleccionados suele colarse audio: lo que solo se ve no se le aplica.
      const visual = clip.kind !== 'audio'
      if (p.color) Object.assign(clip.color, p.color)
      if (visual) {
        if (p.filter) clip.filter = p.filter
        if (p.filterAmount !== undefined) clip.filterAmount = p.filterAmount
        if (p.effects) clip.effects = p.effects
        if (p.removeEffect) clip.effects = clip.effects.filter((e) => e.type !== p.removeEffect)
        if (p.addEffect) {
          const at = clip.effects.findIndex((e) => e.type === p.addEffect!.type)
          if (at >= 0) clip.effects[at] = p.addEffect
          else if (clip.effects.length >= 8) throw new CommandError('Un clip puede tener como máximo 8 efectos')
          else clip.effects.push(p.addEffect)
        }
        if (p.animation !== undefined) clip.animation = mergeAnimation(clip.animation, p.animation)
        if (p.transition !== undefined) clip.transition = p.transition
      }
      if (p.chroma !== undefined) clip.chroma = p.chroma
      if (p.volume !== undefined) clip.volume = p.volume
      if (p.muted !== undefined) clip.muted = p.muted
      if (p.fadeIn !== undefined) clip.fadeIn = Math.min(p.fadeIn, clip.duration)
      if (p.fadeOut !== undefined) clip.fadeOut = Math.min(p.fadeOut, clip.duration)
      if (p.text) {
        if (!clip.text) throw new CommandError(`El clip "${id}" no es de texto`)
        Object.assign(clip.text, p.text)
        if (p.text.content !== undefined) clip.name = p.text.content.slice(0, 40)
      }
    }
    return { changed: p.clipIds }
  }
})

const clipKeyframes = define({
  name: 'clip.keyframes',
  title: 'Animar propiedad',
  description:
    'Define los fotogramas clave de una propiedad (x, y, scale, rotation, opacity, volume). time es relativo al inicio del clip. Lista vacía = quitar la animación.',
  params: z.object({ clipId, property: z.enum(KEYFRAME_PROPS), points: z.array(keyframeSchema) }),
  run(d, p) {
    const { clip } = getClip(d, p.clipId)
    if (p.points.length) clip.keyframes[p.property] = [...p.points].sort((a, b) => a.time - b.time)
    else delete clip.keyframes[p.property]
    return { changed: [clip.id] }
  }
})

const pose = {
  x: z.number().min(-3).max(3).optional().describe('0 = centro; 0.5 = a media pantalla hacia la derecha'),
  y: z.number().min(-3).max(3).optional().describe('0 = centro; positivo = hacia abajo'),
  scale: z.number().min(0.05).max(20).optional(),
  rotation: z.number().min(-3600).max(3600).optional().describe('Grados')
}

const clipAnimate = define({
  name: 'clip.animate',
  title: 'Animar movimiento',
  description:
    'Mueve un video, imagen o texto en pantalla: desde donde esté (o from) hasta el destino to, empezando en start (segundos desde el inicio del clip) y durante duration. Se pueden encadenar varios movimientos.',
  params: z.object({
    clipId,
    start: z.number().min(0).default(0),
    duration: z.number().min(0.05).max(600),
    from: z.object(pose).optional(),
    to: z.object(pose),
    easing: z.enum(EASINGS).optional().describe('ease = arranca y frena suave')
  }),
  run(d, p) {
    const { clip } = getClip(d, p.clipId)
    if (clip.kind === 'audio') throw new CommandError('El audio no se puede mover en pantalla')
    const start = Math.min(snap(d, p.start), clip.duration - frame(d))
    const end = Math.min(snap(d, start + p.duration), clip.duration)
    if (end - start < frame(d) - EPS) throw new CommandError('El movimiento no cabe en el clip')
    const origin = poseAt(clip, start)
    const props = MOTION_PROPS.filter((prop) => p.to[prop] !== undefined || p.from?.[prop] !== undefined)
    if (!props.length) throw new CommandError('Indica a dónde moverlo (to)')
    for (const prop of props) {
      const points = clip.keyframes[prop] ?? []
      const target = p.to[prop] ?? poseAt(clip, end)[prop]
      const after = easingAt(points, end)
      // Lo que hubiera en medio del tramo se sustituye.
      const outside = points.filter((k) => k.time < start - EPS || k.time > end + EPS)
      clip.keyframes[prop] = upsert(
        upsert(outside, { time: start, value: p.from?.[prop] ?? origin[prop], easing: p.easing ?? 'ease' }),
        { time: end, value: target, easing: after }
      )
    }
    return { changed: [clip.id] }
  }
})

const clipPose = define({
  name: 'clip.pose',
  title: 'Colocar en pantalla',
  description:
    'Coloca un clip en pantalla en un instante. Si la propiedad está animada, pone o cambia el punto de ese instante (time, segundos desde el inicio del clip); si no, cambia su posición fija.',
  params: z.object({ clipId, time: z.number().min(0), ...pose }),
  run(d, p) {
    const { clip } = getClip(d, p.clipId)
    // Junto a un punto que ya existe se ajusta ese, no se crea otro pegado a él.
    const near = motionPoints(clip).find((point) => Math.abs(point.time - p.time) < frame(d) * 1.5)
    const time = near ? near.time : Math.min(snap(d, p.time), clip.duration)
    for (const prop of MOTION_PROPS) {
      const value = p[prop]
      if (value === undefined) continue
      const points = clip.keyframes[prop]
      if (points?.length) clip.keyframes[prop] = upsert(points, { time, value, easing: easingAt(points, time) })
      else clip.transform[prop] = value
    }
    return { changed: [clip.id] }
  }
})

const clipMotionPoint = define({
  name: 'clip.motionPoint',
  title: 'Ajustar punto de movimiento',
  description:
    'Cambia un punto del movimiento de un clip, identificado por su instante (time): lo pasa a otro instante (toTime), cambia la curva hasta el siguiente (easing) o lo quita (remove).',
  params: z.object({
    clipId,
    time: z.number().min(0),
    toTime: z.number().min(0).optional(),
    easing: z.enum(EASINGS).optional(),
    remove: z.boolean().optional()
  }),
  run(d, p) {
    const { clip } = getClip(d, p.clipId)
    const at = (k: { time: number }) => Math.abs(k.time - p.time) < frame(d) / 2
    let found = false
    for (const prop of MOTION_PROPS) {
      const points = clip.keyframes[prop]
      const point = points?.find(at)
      if (!points || !point) continue
      found = true
      const rest = points.filter((k) => !at(k))
      if (p.remove) {
        // Sin puntos deja de estar animado y se queda como estaba en ese punto.
        if (rest.length) clip.keyframes[prop] = rest
        else {
          delete clip.keyframes[prop]
          clip.transform[prop] = point.value
        }
        continue
      }
      const time = p.toTime === undefined ? point.time : Math.min(snap(d, p.toTime), clip.duration)
      clip.keyframes[prop] = upsert(rest, { time, value: point.value, easing: p.easing ?? point.easing })
    }
    if (!found) throw new CommandError('No hay ningún punto de movimiento en ese instante')
    return { changed: [clip.id] }
  }
})

const clipDetachAudio = define({
  name: 'clip.detachAudio',
  title: 'Separar audio',
  description: 'Pasa el audio de un clip de video a una pista de audio propia.',
  params: z.object({ clipId }),
  run(d, p) {
    const { clip } = getClip(d, p.clipId)
    const asset = d.assets.find((a) => a.id === clip.assetId)
    if (clip.kind !== 'video' || !asset?.hasAudio) throw new CommandError('El clip no tiene audio que separar')
    const audio = createClip({
      kind: 'audio',
      assetId: clip.assetId,
      name: `${clip.name} (audio)`,
      start: clip.start,
      duration: clip.duration,
      sourceIn: clip.sourceIn,
      speed: clip.speed,
      volume: clip.volume,
      fadeIn: clip.fadeIn,
      fadeOut: clip.fadeOut
    })
    clip.muted = true
    freeTrack(d, 'audio', audio.start, audio.duration).clips.push(audio)
    return { changed: [clip.id, audio.id], clipId: audio.id }
  }
})

const clipSplitAudio = define({
  name: 'clip.splitAudio',
  title: 'Dividir audio en pistas',
  description: 'Pone en pistas aparte las partes ya separadas del audio de un clip (voces y resto) y silencia el original.',
  params: z.object({
    clipId,
    parts: z.array(z.object({ assetId: z.string(), trackName: z.string().min(1).max(40) })).min(1).max(4)
  }),
  run(d, p) {
    const { clip } = getClip(d, p.clipId)
    if (clip.kind !== 'video' && clip.kind !== 'audio') throw new CommandError('Solo se puede dividir el audio de un video o un audio')
    const created: string[] = []
    // Las pistas de audio nuevas van encima: se recorren al revés para que queden en orden.
    for (const part of [...p.parts].reverse()) {
      const asset = d.assets.find((a) => a.id === part.assetId)
      if (!asset || asset.kind !== 'audio') throw new CommandError(`No existe el audio "${part.assetId}"`)
      // El audio separado puede durar unas milésimas menos que el video.
      const duration = Math.min(clip.duration, (asset.duration - clip.sourceIn) / clip.speed)
      if (duration < frame(d) - EPS) throw new CommandError('El audio separado no llega hasta este clip')
      let track = d.tracks.find((t) => t.kind === 'audio' && t.name === part.trackName && !t.locked && !overlaps(t, clip.start, duration))
      if (!track) {
        const created = createTrack('audio', part.trackName)
        d.tracks.unshift(created)
        track = d.tracks.find((t) => t.id === created.id)!
      }
      const audio = createClip({
        kind: 'audio',
        assetId: asset.id,
        name: `${part.trackName}: ${clip.name}`,
        start: clip.start,
        duration,
        sourceIn: clip.sourceIn,
        speed: clip.speed,
        volume: clip.volume,
        fadeIn: Math.min(clip.fadeIn, duration),
        fadeOut: Math.min(clip.fadeOut, duration)
      })
      track.clips.push(audio)
      track.clips.sort((a, b) => a.start - b.start)
      created.unshift(audio.id)
    }
    clip.muted = true
    return { changed: [clip.id, ...created], clipIds: created }
  }
})

const protectSet = define({
  name: 'protect.set',
  title: 'Proteger de la IA',
  description: 'Impide (o vuelve a permitir) que la IA cambie una pista o unos clips. Solo lo puede usar una persona.',
  params: z.object({ trackId: z.string().optional(), clipIds: z.array(clipId).optional(), protected: z.boolean() }),
  run(d, p) {
    const changed: string[] = []
    if (p.trackId) {
      const track = getTrack(d, p.trackId)
      if (p.protected) track.aiLock = true
      else delete track.aiLock
      changed.push(track.id)
    }
    for (const id of p.clipIds ?? []) {
      // Se puede proteger también en una pista con candado.
      const clip = d.tracks.flatMap((t) => t.clips).find((c) => c.id === id)
      if (!clip) throw new CommandError(`No existe el clip "${id}"`)
      if (p.protected) clip.aiLock = true
      else delete clip.aiLock
      changed.push(id)
    }
    return { changed }
  }
})

export const SUBTITLE_TRACK = 'Subtítulos'

const subtitlesAdd = define({
  name: 'subtitles.add',
  title: 'Añadir subtítulos',
  description:
    'Crea subtítulos en una pista propia a partir de una lista de frases con tiempos de la línea de tiempo. Con replace=true sustituye los que haya.',
  params: z.object({
    segments: z.array(z.object({ start: time, end: time, text: z.string().min(1) })).min(1),
    style: textSchema.partial().optional(),
    y: z.number().min(-1).max(1).optional().describe('Posición vertical; 0.36 = parte baja'),
    replace: z.boolean().default(true)
  }),
  run(d, p) {
    let track = d.tracks.find((t) => t.kind === 'visual' && t.name === SUBTITLE_TRACK)
    if (!track) {
      const created = createTrack('visual', SUBTITLE_TRACK)
      d.tracks.push(created)
      track = d.tracks.at(-1)!
    }
    if (track.locked) throw new CommandError('La pista de subtítulos está bloqueada')
    const changed: string[] = []
    if (p.replace) {
      changed.push(...track.clips.map((c) => c.id))
      track.clips = []
    }
    // En vertical los subtítulos suben para no quedar bajo los botones de la red social.
    const vertical = d.settings.height > d.settings.width
    let cursor = 0
    for (const segment of [...p.segments].sort((a, b) => a.start - b.start)) {
      const start = Math.max(snap(d, segment.start), cursor)
      const end = snap(d, segment.end)
      if (end - start < frame(d) - EPS || overlaps(track, start, end - start)) continue
      const clip = createClip({
        kind: 'text',
        name: segment.text.slice(0, 40),
        start,
        duration: end - start,
        text: {
          ...defaultText(segment.text),
          fontSize: vertical ? 64 : 52,
          outline: '#000000',
          outlineWidth: 8,
          shadow: false,
          ...p.style,
          content: segment.text
        }
      })
      clip.transform.y = p.y ?? (vertical ? 0.22 : 0.37)
      track.clips.push(clip)
      changed.push(clip.id)
      cursor = end
    }
    return { changed, trackId: track.id }
  }
})

// ---------- línea de tiempo ----------

const timelineRemoveRanges = define({
  name: 'timeline.removeRanges',
  title: 'Quitar fragmentos',
  description:
    'Elimina uno o varios rangos de tiempo (ideal para silencios o errores). Los tiempos son los actuales, antes de quitar nada. Con ripple=true no quedan huecos.',
  params: z.object({
    ranges: z.array(z.object({ start: time, end: time })).min(1),
    ripple: z.boolean().default(true),
    trackIds: z.array(z.string()).optional().describe('Por defecto, todas las pistas')
  }),
  run(d, p) {
    return { changed: removeRanges(d, p.ranges, p.ripple, p.trackIds) }
  }
})

const timelineCloseGaps = define({
  name: 'timeline.closeGaps',
  title: 'Cerrar huecos',
  description: 'Junta los clips de una pista, o de todas, sin espacios entre ellos.',
  params: z.object({ trackId: z.string().optional() }),
  run(d, p) {
    const changed: string[] = []
    const tracks = p.trackId ? [getTrack(d, p.trackId)] : d.tracks.filter((t) => !t.locked)
    for (const track of tracks) {
      let cursor = 0
      for (const clip of [...track.clips].sort((a, b) => a.start - b.start)) {
        if (Math.abs(clip.start - cursor) > EPS) {
          clip.start = cursor
          changed.push(clip.id)
        }
        cursor = clipEnd(clip)
      }
    }
    return { changed }
  }
})

const markerAdd = define({
  name: 'marker.add',
  title: 'Añadir marcador',
  description: 'Marca un punto de la línea de tiempo con una nota.',
  params: z.object({ time, label: z.string().default('') }),
  run(d, p) {
    const marker = { id: newId('mark'), time: snap(d, p.time), label: p.label }
    d.markers.push(marker)
    d.markers.sort((a, b) => a.time - b.time)
    return { changed: [marker.id], markerId: marker.id }
  }
})

const markerRemove = define({
  name: 'marker.remove',
  title: 'Quitar marcador',
  description: 'Elimina un marcador.',
  params: z.object({ markerId: z.string() }),
  run(d, p) {
    d.markers = d.markers.filter((m) => m.id !== p.markerId)
    return { changed: [p.markerId] }
  }
})

/** Comandos de uso interno: la IA no puede invocarlos (usa media.import y project.open). */
export const INTERNAL_COMMANDS: ReadonlySet<string> = new Set(['project.load', 'asset.add', 'clip.splitAudio', 'protect.set'])

export const COMMANDS = {
  'project.new': projectNew,
  'project.load': projectLoad,
  'project.settings': projectSettings,
  'asset.add': assetAdd,
  'asset.remove': assetRemove,
  'track.add': trackAdd,
  'track.remove': trackRemove,
  'track.update': trackUpdate,
  'clip.add': clipAdd,
  'clip.addText': clipAddText,
  'clip.move': clipMove,
  'timeline.moveClips': timelineMoveClips,
  'clip.trim': clipTrim,
  'clip.split': clipSplit,
  'clip.delete': clipDelete,
  'clip.duplicate': clipDuplicate,
  'clip.speed': clipSpeed,
  'clip.update': clipUpdate,
  'clip.keyframes': clipKeyframes,
  'clip.animate': clipAnimate,
  'clip.pose': clipPose,
  'clip.motionPoint': clipMotionPoint,
  'clip.detachAudio': clipDetachAudio,
  'clip.splitAudio': clipSplitAudio,
  'protect.set': protectSet,
  'subtitles.add': subtitlesAdd,
  'timeline.removeRanges': timelineRemoveRanges,
  'timeline.closeGaps': timelineCloseGaps,
  'marker.add': markerAdd,
  'marker.remove': markerRemove
} as const

export type CommandName = keyof typeof COMMANDS
export type CommandParams<N extends CommandName> = z.input<(typeof COMMANDS)[N]['params']>
