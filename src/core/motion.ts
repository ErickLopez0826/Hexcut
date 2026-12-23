/**
 * Movimiento de un clip: puntos en el tiempo con su posición, tamaño y giro. Por debajo son
 * fotogramas clave de x, y, scale y rotation, así que vista previa y exportación ya lo saben hacer.
 */
import { clipValue } from './evaluate.ts'
import { EPS, type Clip, type Easing, type Keyframe } from './model.ts'

export const MOTION_PROPS = ['x', 'y', 'scale', 'rotation'] as const
export type MotionProp = (typeof MOTION_PROPS)[number]
export type Pose = Record<MotionProp, number>

export interface MotionPoint extends Pose {
  /** Segundos desde el inicio del clip. */
  time: number
  /** Cómo va desde este punto hasta el siguiente. */
  easing: Easing
}

export const hasMotion = (clip: Clip) => MOTION_PROPS.some((prop) => clip.keyframes[prop]?.length)

export const poseAt = (clip: Clip, local: number): Pose => ({
  x: clipValue(clip, 'x', local),
  y: clipValue(clip, 'y', local),
  scale: clipValue(clip, 'scale', local),
  rotation: clipValue(clip, 'rotation', local)
})

/** Los instantes en los que hay algún punto, en orden. */
export function motionPoints(clip: Clip): MotionPoint[] {
  const times: number[] = []
  for (const prop of MOTION_PROPS) {
    for (const k of clip.keyframes[prop] ?? []) if (!times.some((t) => Math.abs(t - k.time) < EPS)) times.push(k.time)
  }
  return times
    .sort((a, b) => a - b)
    .map((time) => {
      const own = MOTION_PROPS.map((p) => clip.keyframes[p]?.find((k) => Math.abs(k.time - time) < EPS)).find(Boolean)
      return { time, easing: own!.easing, ...poseAt(clip, time) }
    })
}

/** Pone un punto, sustituyendo el que hubiera en ese instante. */
export function upsert(points: Keyframe[], point: Keyframe): Keyframe[] {
  return [...points.filter((k) => Math.abs(k.time - point.time) >= EPS), point].sort((a, b) => a.time - b.time)
}

/** La curva que llevaba la animación en ese instante, para no cambiarla al partirla. */
export const easingAt = (points: Keyframe[], time: number): Easing =>
  points.filter((k) => k.time <= time + EPS).at(-1)?.easing ?? 'ease'
