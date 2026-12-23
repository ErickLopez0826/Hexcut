/** Cálculos puros sobre la línea de tiempo, compartidos por vista previa, exportación y audio. */
import { EPS, clipEnd, type Clip, type Easing, type Keyframe, type KeyframeProp, type Project, type Track } from './model.ts'

const ease: Record<Easing, (t: number) => number> = {
  linear: (t) => t,
  ease: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - (1 - t) ** 3,
  hold: () => 0
}

/** Valor de una animación; `points` va ordenado por tiempo. La curva es la del punto de salida. */
export function sampleKeyframes(points: Keyframe[], time: number): number {
  const first = points[0]!
  if (time <= first.time) return first.value
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    if (time <= b.time) {
      const span = b.time - a.time
      return span <= EPS ? b.value : a.value + (b.value - a.value) * ease[a.easing]((time - a.time) / span)
    }
  }
  return points.at(-1)!.value
}

export function clipValue(clip: Clip, prop: KeyframeProp, local: number): number {
  const points = clip.keyframes[prop]
  if (points?.length) return sampleKeyframes(points, local)
  return prop === 'volume' ? clip.volume : clip.transform[prop]
}

export const sourceTime = (clip: Clip, time: number) => clip.sourceIn + (time - clip.start) * clip.speed

/**
 * El volumen de un clip se entiende como lo fuerte que se oye, no como amplitud: el oído nota
 * la mitad de fuerte unos 10 dB menos. Así 50 % suena a la mitad, 200 % al doble y 1 % casi
 * no se oye. Con la amplitud directa, 50 % apenas se notaba (−6 dB).
 */
export const loudnessGain = (volume: number) => Math.max(0, volume) ** Math.log2(10 ** 0.5)

/**
 * Al subir el volumen general, lo que ya sonaba alto se redondea poco a poco en lugar de
 * cortarse de golpe, que se oye como un chasquido.
 */
export function softLimit(sample: number): number {
  const level = Math.abs(sample)
  return level <= 0.8 ? sample : Math.sign(sample) * (0.8 + 0.2 * Math.tanh((level - 0.8) / 0.2))
}

export function audioGain(clip: Clip, local: number): number {
  if (clip.muted || local < 0 || local > clip.duration) return 0
  let gain = loudnessGain(clipValue(clip, 'volume', local))
  if (clip.fadeIn > 0) gain *= Math.min(1, local / clip.fadeIn)
  if (clip.fadeOut > 0) gain *= Math.min(1, (clip.duration - local) / clip.fadeOut)
  return Math.max(0, gain)
}

export interface Layer {
  clip: Clip
  track: Track
  /** Segundos desde el inicio del clip (puede pasar de su duración si sale en una transición). */
  local: number
  transition?: { role: 'in' | 'out'; type: NonNullable<Clip['transition']>['type']; progress: number }
}

/** Capas visibles en `time`, de fondo a frente. */
export function layersAt(project: Project, time: number): Layer[] {
  const layers: Layer[] = []
  for (const track of project.tracks) {
    if (track.kind !== 'visual' || track.hidden) continue
    const index = track.clips.findIndex((c) => time >= c.start - EPS && time < clipEnd(c) - EPS)
    if (index < 0) continue
    const clip = track.clips[index]!
    const local = Math.max(0, time - clip.start)
    const t = clip.transition
    if (t && local < t.duration) {
      const progress = local / t.duration
      const prev = track.clips[index - 1]
      if (prev && Math.abs(clipEnd(prev) - clip.start) < 1.5 / project.settings.fps) {
        layers.push({ clip: prev, track, local: time - prev.start, transition: { role: 'out', type: t.type, progress } })
      }
      layers.push({ clip, track, local, transition: { role: 'in', type: t.type, progress } })
    } else {
      layers.push({ clip, track, local })
    }
  }
  return layers
}

/** Clips que suenan en algún momento de [from, to). */
export function audibleClips(project: Project, from: number, to: number): Clip[] {
  const out: Clip[] = []
  for (const track of project.tracks) {
    if (track.muted) continue
    for (const clip of track.clips) {
      if (clip.muted || clip.start >= to || clipEnd(clip) <= from) continue
      const asset = project.assets.find((a) => a.id === clip.assetId)
      if (asset?.hasAudio && (clip.kind === 'video' || clip.kind === 'audio')) out.push(clip)
    }
  }
  return out
}
