/**
 * Implementación de los efectos del catálogo, casi todos de pixi-filters.
 * Todo depende solo de `amount` y del tiempo, para que la vista previa y el
 * archivo exportado salgan iguales. Las medidas en píxeles se escalan con `k`.
 */
import { BlurFilter, ColorMatrixFilter, Filter, GlProgram, NoiseFilter, defaultFilterVert } from 'pixi.js'
import {
  AdvancedBloomFilter,
  AsciiFilter,
  BloomFilter,
  BulgePinchFilter,
  CRTFilter,
  CrossHatchFilter,
  DotFilter,
  DropShadowFilter,
  EmbossFilter,
  GlitchFilter,
  GodrayFilter,
  MotionBlurFilter,
  OldFilmFilter,
  OutlineFilter,
  PixelateFilter,
  RGBSplitFilter,
  RadialBlurFilter,
  ReflectionFilter,
  ShockwaveFilter,
  SimplexNoiseFilter,
  TiltShiftFilter,
  TwistFilter,
  ZoomBlurFilter
} from 'pixi-filters'

export interface EffectContext {
  amount: number
  /** Segundos desde el inicio del clip. */
  time: number
  /** Tamaño en pantalla del clip, en píxeles de salida. */
  width: number
  height: number
  /** Píxeles de salida por píxel del proyecto. */
  k: number
}

export interface EffectInstance {
  filter?: Filter
  update?(c: EffectContext): void
  /** Desplazamiento de cámara como fracción del lienzo. */
  motion?(c: Pick<EffectContext, 'amount' | 'time'>): { dx: number; dy: number; scale: number }
}

/** Instancia de filtro más la función que la ajusta. */
const make = <F extends Filter>(filter: F, update?: (f: F, c: EffectContext) => void): EffectInstance => ({
  filter,
  ...(update && { update: (c: EffectContext) => update(filter, c) })
})

/** Número pseudoaleatorio repetible en [0, 1). */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

const center = (c: EffectContext) => ({ x: c.width / 2, y: c.height / 2 })

function posterize(): EffectInstance {
  const filter = new Filter({
    glProgram: GlProgram.from({
      vertex: defaultFilterVert,
      fragment: /* glsl */ `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uLevels;
void main() {
  vec4 px = texture(uTexture, vTextureCoord);
  vec3 c = px.a > 0.0 ? px.rgb / px.a : px.rgb;
  finalColor = vec4(floor(c * uLevels + 0.5) / uLevels * px.a, px.a);
}
`
    }),
    resources: { u: { uLevels: { value: 4, type: 'f32' } } }
  })
  return make(filter, (f, { amount }) => {
    ;(f.resources['u'] as { uniforms: { uLevels: number } }).uniforms.uLevels = Math.round(9 - amount * 7)
  })
}

const FACTORIES: Record<string, () => EffectInstance> = {
  blur: () => make(new BlurFilter({ quality: 4 }), (f, c) => (f.strength = c.amount * 40 * c.k)),
  'focus-pull': () =>
    make(new BlurFilter({ quality: 4 }), (f, c) => (f.strength = c.amount * 60 * c.k * Math.max(0, 1 - c.time / 1.5))),
  'motion-blur': () =>
    make(new MotionBlurFilter({ kernelSize: 15 }), (f, c) => (f.velocity = { x: c.amount * 90 * c.k, y: 0 })),
  'zoom-blur': () =>
    make(new ZoomBlurFilter(), (f, c) => {
      f.strength = c.amount * 0.35
      f.center = center(c)
      f.innerRadius = Math.min(c.width, c.height) * 0.1
    }),
  'radial-blur': () =>
    make(new RadialBlurFilter({ kernelSize: 25 }), (f, c) => {
      f.angle = c.amount * 16
      f.center = center(c)
    }),
  'tilt-shift': () =>
    make(new TiltShiftFilter(), (f, c) => {
      f.blur = c.amount * 70 * c.k
      f.gradientBlur = c.height * 0.55
      f.start = { x: 0, y: c.height / 2 }
      f.end = { x: c.width, y: c.height / 2 }
    }),

  'old-film': () =>
    make(new OldFilmFilter({ vignetting: 0.3, vignettingAlpha: 0.6 }), (f, c) => {
      f.sepia = c.amount * 0.7
      f.noise = c.amount * 0.35
      f.scratch = c.amount * 0.6
      f.noiseSize = Math.max(1, 2 * c.k)
      f.seed = noise(Math.floor(c.time * 12))
    }),
  crt: () =>
    make(new CRTFilter({ vignetting: 0.3, vignettingAlpha: 0.8 }), (f, c) => {
      f.curvature = 1 + c.amount * 4
      f.lineWidth = Math.max(1, 3 * c.k)
      f.lineContrast = c.amount * 0.45
      f.noise = c.amount * 0.2
      f.time = c.time * 8
      f.seed = noise(Math.floor(c.time * 24))
    }),
  noise: () =>
    make(new NoiseFilter(), (f, c) => {
      f.noise = c.amount * 0.45
      f.seed = 0.01 + noise(Math.floor(c.time * 30))
    }),
  pixelate: () =>
    make(new PixelateFilter(), (f, c) => (f.size = Math.max(1, Math.round(2 + c.amount * 46 * c.k)))),
  dot: () => make(new DotFilter({ grayscale: false }), (f, c) => (f.scale = (1.5 - c.amount) / Math.max(0.2, c.k))),
  'cross-hatch': () => make(new CrossHatchFilter()),
  ascii: () =>
    make(new AsciiFilter({ replaceColor: false }), (f, c) => (f.size = Math.max(3, Math.round(4 + c.amount * 20 * c.k)))),

  glitch: () =>
    make(new GlitchFilter({ slices: 14, fillMode: 2 }), (f, c) => {
      const step = Math.floor(c.time * 10)
      f.offset = c.amount * 90 * c.k
      f.seed = noise(step)
      // Las franjas se sortean con el tiempo, no al azar, para poder repetirlas al exportar.
      const sizes = Array.from({ length: 14 }, (_, i) => 0.2 + noise(step * 31 + i))
      const total = sizes.reduce((a, b) => a + b, 0)
      f.sizes = Float32Array.from(sizes, (s) => s / total)
      f.offsets = Float32Array.from({ length: 14 }, (_, i) => noise(step * 53 + i) * 2 - 1)
      const split = c.amount * 9 * c.k
      f.red = { x: split, y: 0 }
      f.blue = { x: -split, y: 0 }
    }),
  'rgb-split': () =>
    make(new RGBSplitFilter(), (f, c) => {
      const d = c.amount * 24 * c.k
      f.red = { x: -d, y: 0 }
      f.green = { x: 0, y: 0 }
      f.blue = { x: d, y: 0 }
    }),
  'rgb-pulse': () =>
    make(new RGBSplitFilter(), (f, c) => {
      const d = c.amount * 30 * c.k * Math.abs(Math.sin(c.time * 6))
      f.red = { x: -d, y: d / 3 }
      f.green = { x: 0, y: 0 }
      f.blue = { x: d, y: -d / 3 }
    }),
  simplex: () =>
    make(new SimplexNoiseFilter({ noiseScale: 8 }), (f, c) => {
      f.strength = c.amount * 0.6
      f.offsetZ = c.time * 4
    }),

  bloom: () => make(new BloomFilter(), (f, c) => (f.strength = c.amount * 24 * c.k)),
  'glow-bloom': () =>
    make(new AdvancedBloomFilter({ threshold: 0.45, quality: 5 }), (f, c) => {
      f.bloomScale = c.amount * 2.2
      f.blur = 8 * c.k
    }),
  godray: () =>
    make(new GodrayFilter(), (f, c) => {
      f.alpha = c.amount
      f.time = c.time * 0.6
    }),
  flash: () =>
    make(new ColorMatrixFilter(), (f, c) => f.brightness(1 + c.amount * 3 * Math.exp(-c.time * 7), false)),
  vignette: () =>
    make(new OldFilmFilter({ sepia: 0, noise: 0, scratch: 0, vignettingBlur: 0.35 }), (f, c) => {
      f.vignetting = 0.45 - c.amount * 0.2
      f.vignettingAlpha = c.amount
    }),

  shockwave: () =>
    make(new ShockwaveFilter(), (f, c) => {
      f.center = center(c)
      f.amplitude = c.amount * 70 * c.k
      f.wavelength = 220 * c.k
      f.speed = 900 * c.k
      f.time = c.time % 2
    }),
  twist: () =>
    make(new TwistFilter(), (f, c) => {
      f.radius = Math.min(c.width, c.height) * 0.6
      f.angle = c.amount * 6
      f.offset = center(c)
    }),
  bulge: () =>
    make(new BulgePinchFilter({ center: [0.5, 0.5] }), (f, c) => {
      f.radius = Math.min(c.width, c.height) * 0.65
      f.strength = c.amount
    }),
  pinch: () =>
    make(new BulgePinchFilter({ center: [0.5, 0.5] }), (f, c) => {
      f.radius = Math.min(c.width, c.height) * 0.65
      f.strength = -c.amount
    }),
  reflection: () =>
    make(new ReflectionFilter(), (f, c) => {
      f.boundary = 1 - c.amount * 0.55
      f.time = c.time
    }),
  wobble: () =>
    make(new TwistFilter(), (f, c) => {
      f.radius = Math.max(c.width, c.height) * 0.7
      f.angle = Math.sin(c.time * 5) * c.amount * 1.2
      f.offset = center(c)
    }),

  emboss: () => make(new EmbossFilter(), (f, c) => (f.strength = 1 + c.amount * 12 * c.k)),
  outline: () => make(new OutlineFilter({ color: 0xffffff }), (f, c) => (f.thickness = 1 + c.amount * 16 * c.k)),
  shadow: () =>
    make(new DropShadowFilter({ quality: 4, alpha: 0.6 }), (f, c) => {
      const d = 6 + c.amount * 50 * c.k
      f.offset = { x: d, y: d }
      f.blur = 2 + c.amount * 4
    }),
  invert: () =>
    make(new ColorMatrixFilter(), (f, c) => {
      f.negative(false)
      f.alpha = c.amount
    }),
  posterize,
  shake: () => ({
    motion: ({ amount, time }) => ({
      dx: (Math.sin(time * 13.7) + Math.sin(time * 29.3 + 2)) * 0.006 * amount,
      dy: (Math.sin(time * 17.9 + 1) + Math.sin(time * 23.1)) * 0.006 * amount,
      // Se acerca un poco para que no asomen los bordes al moverse.
      scale: 1 + 0.05 * amount
    })
  })
}

export const createEffect = (type: string): EffectInstance => FACTORIES[type]?.() ?? {}
export const hasEffect = (type: string) => type in FACTORIES
