/** Formatos y opciones de exportación. Lo comparten el diálogo, el motor y el proceso principal. */

export const EXPORT_FORMATS = {
  mp4: { kind: 'video', label: 'MP4', hint: 'El más compatible' },
  mov: { kind: 'video', label: 'MOV', hint: 'Para Apple y edición' },
  webm: { kind: 'video', label: 'WebM', hint: 'Para páginas web' },
  gif: { kind: 'video', label: 'GIF', hint: 'Animación sin sonido' },
  mp3: { kind: 'audio', label: 'MP3', hint: 'Suena en todas partes' },
  m4a: { kind: 'audio', label: 'M4A', hint: 'AAC, pesa poco' },
  wav: { kind: 'audio', label: 'WAV', hint: 'Sin compresión' }
} as const

export type ExportFormat = keyof typeof EXPORT_FORMATS
export const EXPORT_FORMAT_IDS = Object.keys(EXPORT_FORMATS) as [ExportFormat, ...ExportFormat[]]

export const QUALITIES = {
  // En este orden salen los botones: de menos a más calidad.
  ligera: { label: 'Baja', bitsPerPixel: 0.05 },
  media: { label: 'Media', bitsPerPixel: 0.09 },
  alta: { label: 'Alta', bitsPerPixel: 0.14 }
} as const
export type QualityId = keyof typeof QUALITIES

/** Lado corto en píxeles. */
export const VIDEO_RESOLUTIONS = [720, 1080, 1440, 2160] as const
export const GIF_RESOLUTIONS = [240, 360, 480, 720] as const
export const VIDEO_FPS = [24, 25, 30, 50, 60] as const
export const GIF_FPS = [10, 15, 20] as const
/** Solo MP3 y M4A. */
export const AUDIO_KBPS = [128, 192, 320] as const

/** Ancho y alto de salida (siempre pares) para un lado corto dado. */
export function outputSize(settings: { width: number; height: number }, shortSide: number) {
  const k = shortSide / Math.min(settings.width, settings.height)
  return { width: Math.round((settings.width * k) / 2) * 2, height: Math.round((settings.height * k) / 2) * 2 }
}

/** Tamaño aproximado en bytes. `null` en GIF: depende demasiado de lo que se vea. */
export function estimateBytes(o: {
  format: ExportFormat
  width: number
  height: number
  fps: number
  quality: QualityId
  audioKbps: number
  duration: number
}): number | null {
  if (o.format === 'gif') return null
  if (o.format === 'wav') return o.duration * 48_000 * 2 * 2
  if (o.format === 'mp3' || o.format === 'm4a') return (o.duration * o.audioKbps * 1000) / 8
  return (o.duration * (o.width * o.height * o.fps * QUALITIES[o.quality].bitsPerPixel + 192_000)) / 8
}
