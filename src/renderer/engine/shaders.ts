/** Filtro propio de cada clip: ajustes manuales, filtro elegido y pantalla verde. */
import { Filter, GlProgram, defaultFilterVert } from 'pixi.js'
import type { Clip } from '../../core/model.ts'
import { GRADE_GLSL, gradeUniforms } from './grade.ts'

const fragment = /* glsl */ `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform vec4 uAdjust;  // brillo, contraste, saturación, temperatura
uniform vec3 uKey;
uniform float uTolerance;
uniform float uSoftness;
uniform float uChroma;
${GRADE_GLSL}
vec2 chroma(vec3 c) {
  float y = luma(c);
  return vec2((c.b - y) * 0.5389, (c.r - y) * 0.635);
}

void main() {
  vec4 px = texture(uTexture, vTextureCoord);
  float a = px.a;
  vec3 c = a > 0.0 ? px.rgb / a : px.rgb;

  if (uChroma > 0.5) {
    float d = distance(chroma(c), chroma(uKey));
    float keep = smoothstep(uTolerance * 0.5, uTolerance * 0.5 + uSoftness * 0.25 + 0.001, d);
    a *= keep;
    // Quita el reflejo del color de fondo en los bordes.
    float spill = 1.0 - smoothstep(uTolerance * 0.5, uTolerance * 0.5 + 0.25, d);
    c = mix(c, vec3(luma(c)), spill * 0.8);
  }

  c += uAdjust.x * 0.5;
  c = (c - 0.5) * (1.0 + uAdjust.y) + 0.5;
  c = mix(vec3(luma(c)), c, 1.0 + uAdjust.z);
  c += vec3(0.12, 0.02, -0.12) * uAdjust.w;

  c = grade(clamp(c, 0.0, 1.0), vTextureCoord * uInputSize.xy / uOutputFrame.zw);
  finalColor = vec4(c * a, a);
}
`

const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255
]

export function createClipFilter(): Filter {
  const f32 = () => ({ value: 0, type: 'f32' as const })
  const vec3 = () => ({ value: new Float32Array(3), type: 'vec3<f32>' as const })
  const vec4 = () => ({ value: new Float32Array(4), type: 'vec4<f32>' as const })
  return new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment }),
    resources: {
      u: {
        uAdjust: vec4(),
        uKey: vec3(),
        uTolerance: f32(),
        uSoftness: f32(),
        uChroma: f32(),
        uBasic: vec4(),
        uTonal: vec4(),
        uGain: vec3(),
        uTone: vec3(),
        uShadows: vec3(),
        uHighlights: vec3(),
        uAmount: f32()
      }
    }
  })
}

export const needsFilter = (c: Clip) =>
  c.filter !== 'none' || c.chroma !== null || Object.values(c.color).some((v) => v !== 0)

export function updateClipFilter(filter: Filter, clip: Clip) {
  const u = (filter.resources['u'] as { uniforms: Record<string, unknown> }).uniforms
  const set = (name: string, value: number[]) => (u[name] as Float32Array).set(value)
  const { brightness, contrast, saturation, temperature } = clip.color
  set('uAdjust', [brightness, contrast, saturation, temperature])
  const { uAmount, ...vectors } = gradeUniforms(clip.filter, clip.filterAmount)
  for (const [name, value] of Object.entries(vectors)) set(name, value)
  u['uAmount'] = uAmount
  u['uChroma'] = clip.chroma ? 1 : 0
  if (clip.chroma) {
    set('uKey', hexToRgb(clip.chroma.color))
    u['uTolerance'] = clip.chroma.tolerance
    u['uSoftness'] = clip.chroma.softness
  }
}
