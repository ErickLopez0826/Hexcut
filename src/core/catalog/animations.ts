/** Animaciones de entrada, salida y bucle. Son funciones puras del tiempo. */
export interface AnimationInfo {
  id: string
  name: string
  textOnly?: boolean
}

export const ENTRANCES: AnimationInfo[] = [
  { id: 'fade', name: 'Aparecer' },
  { id: 'rise', name: 'Subir' },
  { id: 'drop', name: 'Caer' },
  { id: 'from-left', name: 'Desde la izquierda' },
  { id: 'from-right', name: 'Desde la derecha' },
  { id: 'zoom-in', name: 'Crecer' },
  { id: 'zoom-out', name: 'Encoger' },
  { id: 'pop', name: 'Salto' },
  { id: 'bounce', name: 'Rebote' },
  { id: 'spin', name: 'Giro' },
  { id: 'swing', name: 'Balanceo' },
  { id: 'typewriter', name: 'Máquina de escribir', textOnly: true },
  { id: 'words', name: 'Palabra por palabra', textOnly: true }
]

export const LOOPS: AnimationInfo[] = [
  { id: 'pulse', name: 'Latido' },
  { id: 'float', name: 'Flotar' },
  { id: 'shake', name: 'Temblor' },
  { id: 'wiggle', name: 'Meneo' },
  { id: 'blink', name: 'Parpadeo' },
  { id: 'slow-zoom', name: 'Acercar lentamente' }
]

export interface Motion {
  /** Desplazamientos como fracción del lienzo. */
  dx: number
  dy: number
  scale: number
  rotation: number
  opacity: number
  /** Fracción del texto visible, 0..1. */
  reveal: number
}

const out = (t: number) => 1 - (1 - t) ** 3
const back = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2
const bounce = (t: number) => {
  const n = 7.5625
  const d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375
  return n * (t -= 2.625 / d) * t + 0.984375
}

/** `p` va de 0 (fuera) a 1 (en su sitio). */
function entrance(id: string, p: number, m: Motion) {
  const e = out(p)
  const fade = () => (m.opacity *= Math.min(1, p * 2.5))
  switch (id) {
    case 'fade': m.opacity *= p; break
    case 'rise': m.dy += (1 - e) * 0.18; fade(); break
    case 'drop': m.dy -= (1 - e) * 0.18; fade(); break
    case 'from-left': m.dx -= (1 - e) * 0.7; fade(); break
    case 'from-right': m.dx += (1 - e) * 0.7; fade(); break
    case 'zoom-in': m.scale *= 0.3 + 0.7 * e; fade(); break
    case 'zoom-out': m.scale *= 1.8 - 0.8 * e; fade(); break
    case 'pop': m.scale *= Math.max(0.01, back(p)); fade(); break
    case 'bounce': m.dy -= (1 - bounce(p)) * 0.35; fade(); break
    case 'spin': m.rotation -= (1 - e) * 360; m.scale *= 0.2 + 0.8 * e; fade(); break
    case 'swing': m.rotation += Math.sin(p * Math.PI * 4) * 18 * (1 - p); fade(); break
    case 'typewriter':
    case 'words': m.reveal *= p; break
  }
}

function loop(id: string, t: number, duration: number, m: Motion) {
  switch (id) {
    case 'pulse': m.scale *= 1 + 0.06 * Math.sin(t * Math.PI * 2); break
    case 'float': m.dy += 0.015 * Math.sin(t * Math.PI); break
    case 'shake': m.dx += 0.006 * Math.sin(t * 47); m.dy += 0.006 * Math.sin(t * 61 + 1); break
    case 'wiggle': m.rotation += 4 * Math.sin(t * Math.PI * 3); break
    case 'blink': m.opacity *= t % 1 < 0.6 ? 1 : 0.15; break
    case 'slow-zoom': m.scale *= 1 + 0.15 * Math.min(1, t / duration); break
  }
}

export interface Animation {
  in: string | null
  out: string | null
  loop: string | null
  /** Segundos que dura la entrada y la salida. */
  duration: number
}

export function motionAt(animation: Animation | null, local: number, clipDuration: number): Motion {
  const m: Motion = { dx: 0, dy: 0, scale: 1, rotation: 0, opacity: 1, reveal: 1 }
  if (!animation) return m
  const span = Math.max(0.05, Math.min(animation.duration, clipDuration / 2))
  // La escritura necesita más tiempo para leerse.
  const enter = animation.in === 'typewriter' || animation.in === 'words' ? Math.max(span, clipDuration * 0.6) : span
  if (animation.in && local < enter) entrance(animation.in, Math.max(0, local / enter), m)
  const left = clipDuration - local
  if (animation.out && left < span) entrance(animation.out, Math.max(0, left / span), m)
  if (animation.loop) loop(animation.loop, local, clipDuration, m)
  return m
}
