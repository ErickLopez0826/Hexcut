/**
 * Modelo del proyecto. Es la única fuente de verdad: la interfaz, el motor de
 * render y la IA leen estas mismas estructuras. Los tiempos van en segundos.
 */
import { z } from 'zod'
import { ENTRANCES, LOOPS } from './catalog/animations.ts'
import { isEffect } from './catalog/effects.ts'
import { isFilter } from './catalog/filters.ts'
import { isTransition } from './catalog/transitions.ts'

export const FORMATS = {
  youtube: { label: 'YouTube 16:9', width: 1920, height: 1080 },
  reels: { label: 'Reels / TikTok 9:16', width: 1080, height: 1920 },
  square: { label: 'Cuadrado 1:1', width: 1080, height: 1080 },
  portrait: { label: 'Vertical 4:5', width: 1080, height: 1350 }
} as const
export type FormatId = keyof typeof FORMATS
export const FORMAT_IDS = Object.keys(FORMATS) as [FormatId, ...FormatId[]]

export const FITS = ['contain', 'cover', 'blur'] as const
export const KEYFRAME_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity', 'volume'] as const
export const EASINGS = ['linear', 'ease', 'easeIn', 'easeOut', 'hold'] as const
export type KeyframeProp = (typeof KEYFRAME_PROPS)[number]
export type Easing = (typeof EASINGS)[number]

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Usa un color como #ff8800')

export const transformSchema = z.object({
  /** Desplazamiento del centro, como fracción del ancho/alto del lienzo. */
  x: z.number().min(-3).max(3),
  y: z.number().min(-3).max(3),
  scale: z.number().min(0.01).max(20),
  rotation: z.number().min(-3600).max(3600),
  opacity: z.number().min(0).max(1)
})
/** Fracciones recortadas desde cada borde. Los opuestos deben dejar algo visible. */
export const cropSchema = z.object({
  left: z.number().min(0).max(0.95),
  top: z.number().min(0).max(0.95),
  right: z.number().min(0).max(0.95),
  bottom: z.number().min(0).max(0.95)
})
export const colorSchema = z.object({
  brightness: z.number().min(-1).max(1),
  contrast: z.number().min(-1).max(1),
  saturation: z.number().min(-1).max(1),
  temperature: z.number().min(-1).max(1)
})
export const textSchema = z.object({
  content: z.string().max(2000),
  fontFamily: z.string(),
  /** Tamaño en píxeles sobre un lienzo cuyo lado corto mide 1080. */
  fontSize: z.number().min(8).max(600),
  color: hex,
  bold: z.boolean(),
  italic: z.boolean(),
  align: z.enum(['left', 'center', 'right']),
  background: hex.nullable(),
  outline: hex.nullable(),
  outlineWidth: z.number().min(0).max(40),
  shadow: z.boolean(),
  shadowColor: hex,
  /** Segundo color de un degradado vertical. */
  color2: hex.nullable(),
  /** Color de un resplandor alrededor de las letras. */
  glow: hex.nullable(),
  letterSpacing: z.number().min(-10).max(80),
  uppercase: z.boolean()
})
export const effectSchema = z.object({
  type: z.string().refine(isEffect, 'Efecto desconocido; consulta la herramienta catalog'),
  amount: z.number().min(0).max(1)
})
const animationId = (list: { id: string }[]) =>
  z.string().refine((id) => list.some((a) => a.id === id), 'Animación desconocida; consulta la herramienta catalog').nullable()
export const animationSchema = z.object({
  in: animationId(ENTRANCES),
  out: animationId(ENTRANCES),
  loop: animationId(LOOPS),
  duration: z.number().min(0.1).max(5)
})
export const chromaSchema = z.object({
  color: hex,
  tolerance: z.number().min(0).max(1),
  softness: z.number().min(0).max(1)
})
export const transitionSchema = z.object({
  type: z.string().refine(isTransition, 'Transición desconocida; consulta la herramienta catalog'),
  duration: z.number().min(0.05).max(5)
})
export const keyframeSchema = z.object({
  /** Segundos desde el inicio del clip. */
  time: z.number().min(0),
  value: z.number(),
  easing: z.enum(EASINGS)
})

export const clipSchema = z.object({
  id: z.string(),
  kind: z.enum(['video', 'image', 'audio', 'text']),
  assetId: z.string().nullable(),
  name: z.string(),
  start: z.number().min(0),
  duration: z.number().positive(),
  /** Punto del archivo original donde empieza el clip. */
  sourceIn: z.number().min(0),
  speed: z.number().min(0.1).max(10),
  fit: z.enum(FITS),
  transform: transformSchema,
  crop: cropSchema,
  color: colorSchema,
  filter: z.string().refine(isFilter, 'Filtro desconocido; consulta la herramienta catalog'),
  filterAmount: z.number().min(0).max(1),
  effects: z.array(effectSchema).max(8),
  animation: animationSchema.nullable(),
  chroma: chromaSchema.nullable(),
  volume: z.number().min(0).max(4),
  muted: z.boolean(),
  fadeIn: z.number().min(0),
  fadeOut: z.number().min(0),
  text: textSchema.nullable(),
  transition: transitionSchema.nullable(),
  keyframes: z.partialRecord(z.enum(KEYFRAME_PROPS), z.array(keyframeSchema)),
  /** La IA no puede cambiar este clip. */
  aiLock: z.boolean().optional(),
  /** Qué le hizo la IA ("creado", "filtro"…). Lo que después cambie una persona sale de la lista. */
  ai: z.array(z.string()).optional()
})

export const trackSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['visual', 'audio']),
  muted: z.boolean(),
  hidden: z.boolean(),
  locked: z.boolean(),
  /** La IA no puede cambiar nada de esta pista. */
  aiLock: z.boolean().optional(),
  /** Qué cambió la IA en la pista (silencio, visibilidad, nombre). */
  ai: z.array(z.string()).optional(),
  clips: z.array(clipSchema)
})

/** Rutas de red (\\\\servidor) y URLs no se admiten: un proyecto ajeno no debe provocar conexiones. */
export const isLocalPath = (path: string) => !/^[\\/]{2}/.test(path) && !/^[a-z][a-z0-9+.-]+:/i.test(path)
const localPath = z.string().refine(isLocalPath, 'Solo se admiten archivos de este equipo')

export const assetSchema = z.object({
  id: z.string(),
  kind: z.enum(['video', 'image', 'audio']),
  name: z.string(),
  path: localPath,
  /** Copia en un formato que el motor sí puede leer, si el original no sirve. */
  proxyPath: localPath.optional(),
  /** En una imagen sin fondo, el recurso del que salió: permite recuperarlo. */
  cutoutOf: z.string().optional(),
  /** En un audio separado: si es la parte de las voces o el resto (que no se subtitula). */
  stem: z.enum(['voice', 'other']).optional(),
  /** Lo importó o lo creó la IA. */
  ai: z.boolean().optional(),
  duration: z.number().min(0),
  width: z.number().min(0),
  height: z.number().min(0),
  fps: z.number().min(0),
  hasAudio: z.boolean()
})

export const markerSchema = z.object({ id: z.string(), time: z.number().min(0), label: z.string() })

export const projectSchema = z.object({
  version: z.literal(1),
  name: z.string(),
  settings: z.object({
    // Los proyectos anteriores distinguían "tiktok", que era el mismo lienzo que "reels".
    format: z.preprocess((v) => (v === 'tiktok' ? 'reels' : v), z.enum(FORMAT_IDS)),
    width: z.number().int().min(16).max(7680),
    height: z.number().int().min(16).max(7680),
    fps: z.number().int().min(1).max(120),
    background: hex,
    /** Volumen general de todo el video; se entiende igual que el de un clip. */
    volume: z.number().min(0).max(2)
  }),
  assets: z.array(assetSchema),
  /** El primer elemento es la capa del fondo. */
  tracks: z.array(trackSchema),
  markers: z.array(markerSchema)
})

export type Transform = z.infer<typeof transformSchema>
export type Crop = z.infer<typeof cropSchema>
export type ColorAdjust = z.infer<typeof colorSchema>
export type TextStyle = z.infer<typeof textSchema>
export type Transition = z.infer<typeof transitionSchema>
export type Keyframe = z.infer<typeof keyframeSchema>
export type Clip = z.infer<typeof clipSchema>
export type Track = z.infer<typeof trackSchema>
export type Asset = z.infer<typeof assetSchema>
export type Marker = z.infer<typeof markerSchema>
export type Project = z.infer<typeof projectSchema>

export const EPS = 1e-6

export const newId = (prefix: string) =>
  `${prefix}_${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`

export const defaultTransform = (): Transform => ({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
export const defaultCrop = (): Crop => ({ left: 0, top: 0, right: 0, bottom: 0 })
export const defaultColor = (): ColorAdjust => ({ brightness: 0, contrast: 0, saturation: 0, temperature: 0 })
export const defaultText = (content: string): TextStyle => ({
  content,
  fontFamily: 'Segoe UI',
  fontSize: 72,
  color: '#ffffff',
  bold: true,
  italic: false,
  align: 'center',
  background: null,
  outline: null,
  outlineWidth: 6,
  shadow: true,
  shadowColor: '#000000',
  color2: null,
  glow: null,
  letterSpacing: 0,
  uppercase: false
})

export function createClip(partial: Partial<Clip> & Pick<Clip, 'kind' | 'start' | 'duration'>): Clip {
  return {
    id: newId('clip'),
    assetId: null,
    name: 'Clip',
    sourceIn: 0,
    speed: 1,
    fit: 'contain',
    transform: defaultTransform(),
    crop: defaultCrop(),
    color: defaultColor(),
    filter: 'none',
    filterAmount: 1,
    effects: [],
    animation: null,
    chroma: null,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    text: null,
    transition: null,
    keyframes: {},
    ...partial
  }
}

export function createTrack(kind: Track['kind'], name: string): Track {
  return { id: newId('track'), name, kind, muted: false, hidden: false, locked: false, clips: [] }
}

export function createProject(name = 'Proyecto sin título', format: FormatId = 'youtube'): Project {
  const { width, height } = FORMATS[format]
  return {
    version: 1,
    name,
    settings: { format, width, height, fps: 30, background: '#000000', volume: 1 },
    assets: [],
    tracks: [createTrack('audio', 'Audio 1'), createTrack('visual', 'Video 1'), createTrack('visual', 'Texto')],
    markers: []
  }
}

/** Completa los campos que no existían en proyectos guardados por versiones anteriores. */
export function migrateProject(raw: unknown): unknown {
  const project = structuredClone(raw) as { settings?: Record<string, unknown>; tracks?: { clips?: Record<string, any>[] }[] }
  if (project?.settings) project.settings['volume'] ??= 1
  for (const track of project?.tracks ?? []) {
    for (const clip of track.clips ?? []) {
      clip['filterAmount'] ??= 1
      clip['effects'] ??= []
      clip['animation'] ??= null
      if (clip['text']) clip['text'] = { ...defaultText(''), ...clip['text'] }
    }
  }
  return project
}

export const clipEnd = (c: Clip) => c.start + c.duration

export const projectDuration = (p: Project) =>
  p.tracks.reduce((max, t) => t.clips.reduce((m, c) => Math.max(m, clipEnd(c)), max), 0)

export function findClip(p: Project, clipId: string): { clip: Clip; track: Track } | null {
  for (const track of p.tracks) {
    const clip = track.clips.find((c) => c.id === clipId)
    if (clip) return { clip, track }
  }
  return null
}
