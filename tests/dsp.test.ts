import { describe, expect, it } from 'vitest'
import { Fft, Spectrogram } from '../src/core/dsp.ts'

/** Transformada directa, lenta pero evidente, para comparar. */
function dft(re: number[], im: number[]) {
  const n = re.length
  return re.map((_, k) => {
    let sr = 0
    let si = 0
    for (let t = 0; t < n; t++) {
      const a = (-2 * Math.PI * k * t) / n
      sr += re[t]! * Math.cos(a) - im[t]! * Math.sin(a)
      si += re[t]! * Math.sin(a) + im[t]! * Math.cos(a)
    }
    return [sr, si] as const
  })
}

describe('Fft', () => {
  it.each([8, 12, 15, 60])('coincide con la transformada directa (n = %i)', (n) => {
    const re = Array.from({ length: n }, (_, i) => Math.sin(i * 1.7) + 0.2 * i)
    const im = Array.from({ length: n }, (_, i) => Math.cos(i * 0.9))
    const a = Float64Array.from(re)
    const b = Float64Array.from(im)
    new Fft(n).run(a, b)
    dft(re, im).forEach(([r, i], k) => {
      expect(a[k]).toBeCloseTo(r, 6)
      expect(b[k]).toBeCloseTo(i, 6)
    })
  })

  it('la inversa devuelve la señal multiplicada por n', () => {
    const n = 7680
    const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i / 7))
    const im = new Float64Array(n)
    const fft = new Fft(n)
    fft.run(re, im)
    fft.run(re, im, true)
    expect(re[100]! / n).toBeCloseTo(Math.sin(100 / 7), 9)
    expect(im[100]! / n).toBeCloseTo(0, 9)
  })
})

describe('Spectrogram', () => {
  it('reconstruye un estéreo con los dos canales distintos', () => {
    // Con todas las frecuencias (n/2 + 1) no se pierde nada.
    const s = new Spectrogram(64, 16, 33, 20)
    const left = Float32Array.from({ length: s.size }, (_, i) => Math.sin(i / 3))
    const right = Float32Array.from({ length: s.size }, (_, i) => Math.cos(i / 5) * 0.5)
    const spec = new Float32Array(4 * 33 * 20)
    s.forward(left, right, spec)
    const l = new Float32Array(s.size)
    const r = new Float32Array(s.size)
    s.inverse(spec, l, r)
    for (let i = 0; i < s.size; i++) {
      expect(l[i]).toBeCloseTo(left[i]!, 4)
      expect(r[i]).toBeCloseTo(right[i]!, 4)
    }
  })
})
