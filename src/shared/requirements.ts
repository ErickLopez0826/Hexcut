/**
 * Qué puede hacer cada equipo con las funciones de IA local, y con qué modelo de subtítulos.
 * Las cifras salen de mediciones en un i5-12400F, 32 GB y una RTX 5060 Ti de 8 GB; en otros
 * equipos son orientativas.
 */

export type SubtitleQuality = 'fast' | 'balanced' | 'max'
export type SubtitleChoice = 'auto' | SubtitleQuality

export interface SystemInfo {
  /** Memoria instalada. Windows informa algo menos de la nominal (16 GB ≈ 15,8). */
  ramGB: number
  /** Hilos lógicos del procesador. */
  threads: number
  cpu: string
  /** vramGB solo se conoce en las NVIDIA. */
  gpu: { name: string; vramGB: number | null; nvidia: boolean } | null
}

export const SUBTITLE_LABELS: Record<SubtitleQuality, string> = {
  fast: 'Ligera',
  balanced: 'Equilibrada',
  max: 'Máxima'
}

/** Memoria de vídeo necesaria (0,8, 1,1 y 2,3 GB medidos, más lo que ya ocupa Windows). */
const GPU_MIN_VRAM: Record<SubtitleQuality, number> = { fast: 1.8, balanced: 1.8, max: 3.5 }

/** Minutos de espera por minuto de audio en el procesador, con 6 hilos de cálculo. */
const CPU_RATE: Record<SubtitleQuality, number> = { fast: 0.23, balanced: 0.73, max: 1.15 }

/** Hilos que se le dan a whisper: uno por núcleo físico, sin pasar de 8. */
export const computeThreads = (threads: number) => Math.max(2, Math.min(8, Math.floor(threads / 2)))

export const usesGpu = (info: SystemInfo, quality: SubtitleQuality) =>
  Boolean(info.gpu?.nvidia) && (info.gpu?.vramGB ?? 0) >= GPU_MIN_VRAM[quality]

export function recommendedSubtitles(info: SystemInfo): SubtitleQuality {
  if (usesGpu(info, 'max')) return 'max'
  return usesGpu(info, 'balanced') ? 'balanced' : 'fast'
}

export const resolveSubtitles = (info: SystemInfo, choice: SubtitleChoice) =>
  choice === 'auto' ? recommendedSubtitles(info) : choice

/** Minutos que tarda en el procesador por cada 10 minutos de audio. */
export function cpuMinutes(info: SystemInfo, quality: SubtitleQuality): number {
  const used = computeThreads(info.threads)
  const slower = used >= 6 ? 1 : used >= 4 ? 1.3 : 2
  return Math.max(1, Math.round(10 * CPU_RATE[quality] * slower))
}

/** Frase corta sobre lo que se puede esperar de una calidad en este equipo. */
export function subtitleSpeed(info: SystemInfo, quality: SubtitleQuality): string {
  return usesGpu(info, quality)
    ? 'Rápido: usa tu tarjeta gráfica'
    : `En el procesador: unos ${cpuMinutes(info, quality)} min por cada 10 de video`
}

/** ok = bien; slow = funciona, pero lento; limited = solo en parte; no = no disponible. */
export type FeatureStatus = 'ok' | 'slow' | 'limited' | 'no'

export interface Feature {
  id: 'editor' | 'subtitles' | 'translate' | 'voices' | 'cutout' | 'chat'
  label: string
  status: FeatureStatus
  /** Qué pasa en este equipo. */
  detail: string
  minimum: string
  recommended: string
  /** Lo que descarga la primera vez. */
  download: string
}

export function featureReport(info: SystemInfo): Feature[] {
  const enoughCpu = info.threads >= 4
  const quality = recommendedSubtitles(info)
  const nvidia = Boolean(info.gpu?.nvidia)
  return [
    {
      id: 'editor',
      label: 'Editar y exportar',
      status: info.ramGB >= 7.5 && enoughCpu ? 'ok' : 'slow',
      detail: info.ramGB >= 7.5 && enoughCpu ? 'Tu equipo cumple para editar y exportar' : 'Funciona; con videos largos o 4K irá justo',
      minimum: 'Windows 10 u 11 de 64 bits, 4 hilos y 8 GB de memoria',
      recommended: '6 núcleos y 16 GB',
      download: 'FFmpeg (120 MB), solo si el equipo no lo tiene'
    },
    {
      id: 'subtitles',
      label: 'Subtítulos automáticos',
      status: info.ramGB < 3.5 ? 'no' : usesGpu(info, quality) || enoughCpu ? 'ok' : 'slow',
      detail:
        info.ramGB < 3.5
          ? 'Hace falta más memoria'
          : `Calidad ${SUBTITLE_LABELS[quality].toLowerCase()}. ${subtitleSpeed(info, quality)}`,
      minimum: '4 GB de memoria y 4 hilos',
      recommended: 'NVIDIA con 4 GB de memoria de video o más',
      download: usesGpu(info, quality) ? 'Hasta 1,8 GB (2,4 GB en disco)' : 'Unos 200 MB (600 MB o 1,1 GB si eliges más calidad)'
    },
    {
      id: 'translate',
      label: 'Traducir subtítulos',
      status: info.ramGB < 3.5 ? 'no' : 'ok',
      detail: info.ramGB < 3.5 ? 'Hace falta más memoria' : 'En el procesador: unos 2 min por cada 300 subtítulos (el doble si no interviene el inglés)',
      minimum: '4 GB de memoria',
      recommended: 'Cualquier equipo que edite bien',
      download: 'Unos 120 MB por idioma'
    },
    {
      id: 'voices',
      label: 'Separar voces',
      status: info.ramGB < 3.5 ? 'no' : nvidia ? 'ok' : 'slow',
      detail:
        info.ramGB < 3.5
          ? 'Hace falta más memoria'
          : nvidia
            ? 'Usa tu tarjeta gráfica'
            : 'Usa la gráfica si puede; si no, el procesador (unos 6 min por cada 10 de audio)',
      minimum: '8 GB de memoria',
      recommended: 'Tarjeta gráfica con 2 GB o más',
      download: '67 MB'
    },
    {
      id: 'cutout',
      label: 'Quitar el fondo de imágenes',
      status: info.ramGB >= 15 ? 'ok' : info.ramGB >= 3.5 ? 'limited' : 'no',
      detail:
        info.ramGB >= 15
          ? 'Las dos calidades'
          : info.ramGB >= 3.5
            ? 'Solo la calidad rápida: la máxima usa unos 7 GB mientras trabaja'
            : 'Hace falta más memoria',
      minimum: '4 GB de memoria (calidad rápida)',
      recommended: '16 GB (calidad máxima)',
      download: '180 MB la rápida y 115 MB la máxima'
    },
    {
      id: 'chat',
      label: 'Asistente de IA',
      status: 'ok',
      detail: 'Funciona en la nube: no depende de la potencia de tu equipo',
      minimum: 'Internet y tu propia cuenta de Claude o de Google',
      recommended: 'Una suscripción con cuota suficiente',
      download: 'Claude Code o Antigravity CLI'
    }
  ]
}
