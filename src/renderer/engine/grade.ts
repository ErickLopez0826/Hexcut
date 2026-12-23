/**
 * Corrección de color en GLSL, compartida por el compositor y las miniaturas
 * de la biblioteca: un filtro es solo un juego de valores para estos uniformes.
 */
import { filterRecipe } from '../../core/catalog/filters.ts'

export const GRADE_GLSL = /* glsl */ `
uniform vec4 uBasic;   // brillo, contraste, saturación, tono (radianes)
uniform vec4 uTonal;   // blanco y negro, negros levantados, gamma, viñeta
uniform vec3 uGain;
uniform vec3 uTone;
uniform vec3 uShadows;
uniform vec3 uHighlights;
uniform float uAmount;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 rotateHue(vec3 c, float a) {
  vec3 k = vec3(0.57735);
  return c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - cos(a));
}

vec3 grade(vec3 source, vec2 uv) {
  vec3 c = source + uBasic.x * 0.5;
  c = (c - 0.5) * (1.0 + uBasic.y) + 0.5;
  c = mix(vec3(luma(c)), c, 1.0 + uBasic.z);
  if (uBasic.w != 0.0) c = rotateHue(c, uBasic.w);
  c *= uGain;
  c = mix(c, luma(c) * uTone, uTonal.x);
  float l = clamp(luma(c), 0.0, 1.0);
  c += uShadows * (1.0 - l) + uHighlights * l;
  c = pow(max(c, 0.0), vec3(1.0 / uTonal.z));
  c = c * (1.0 - uTonal.y) + uTonal.y;
  c *= 1.0 - uTonal.w * smoothstep(0.3, 0.75, distance(uv, vec2(0.5)));
  return mix(source, clamp(c, 0.0, 1.0), uAmount);
}
`

export interface GradeUniforms {
  uBasic: number[]
  uTonal: number[]
  uGain: number[]
  uTone: number[]
  uShadows: number[]
  uHighlights: number[]
  uAmount: number
}

export function gradeUniforms(filterId: string, amount = 1): GradeUniforms {
  const f = filterRecipe(filterId)
  return {
    uBasic: [f.brightness ?? 0, f.contrast ?? 0, f.saturation ?? 0, ((f.hue ?? 0) * Math.PI) / 180],
    uTonal: [f.mono ?? 0, f.lift ?? 0, f.gamma ?? 1, f.vignette ?? 0],
    uGain: f.gain ?? [1, 1, 1],
    uTone: f.tone ?? [1, 1, 1],
    uShadows: f.shadows ?? [0, 0, 0],
    uHighlights: f.highlights ?? [0, 0, 0],
    uAmount: f.id === 'none' ? 0 : amount
  }
}
