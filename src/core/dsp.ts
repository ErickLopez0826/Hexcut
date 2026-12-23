/** Transformada de Fourier por bloques, para separar voces del resto del sonido. */

/** FFT compleja de longitud n = producto de 2, 3 y 5 (los modelos usan 6144 o 7680). */
export class Fft {
  readonly n: number
  private readonly factors: number[] = []
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly scratchRe: Float64Array
  private readonly scratchIm: Float64Array

  constructor(n: number) {
    this.n = n
    let rest = n
    for (const p of [2, 3, 5]) {
      while (rest % p === 0) {
        this.factors.push(p)
        rest /= p
      }
    }
    if (rest !== 1) throw new Error(`Longitud de FFT no admitida: ${n}`)
    this.cos = Float64Array.from({ length: n }, (_, i) => Math.cos((-2 * Math.PI * i) / n))
    this.sin = Float64Array.from({ length: n }, (_, i) => Math.sin((-2 * Math.PI * i) / n))
    this.scratchRe = new Float64Array(n)
    this.scratchIm = new Float64Array(n)
  }

  /** Transforma en el propio sitio. La inversa no divide entre n. */
  run(re: Float64Array, im: Float64Array, inverse = false) {
    const { n, cos, sin } = this
    const sign = inverse ? -1 : 1
    let xr = re
    let xi = im
    let yr = this.scratchRe
    let yi = this.scratchIm
    let length = n
    let stride = 1
    // Stockham: cada factor deja los datos ya ordenados, sin reordenar al final.
    for (const p of this.factors) {
      const m = length / p
      for (let q = 0; q < m; q++) {
        for (let r = 0; r < p; r++) {
          const turn = ((q * r) % length) * (n / length)
          const wr = cos[turn]!
          const wi = sign * sin[turn]!
          for (let k = 0; k < stride; k++) {
            let sr = 0
            let si = 0
            for (let j = 0; j < p; j++) {
              const at = k + stride * (q + j * m)
              const t = ((j * r) % p) * (n / p)
              const cr = cos[t]!
              const ci = sign * sin[t]!
              sr += xr[at]! * cr - xi[at]! * ci
              si += xr[at]! * ci + xi[at]! * cr
            }
            const to = k + stride * (p * q + r)
            yr[to] = sr * wr - si * wi
            yi[to] = sr * wi + si * wr
          }
        }
      }
      ;[xr, yr] = [yr, xr]
      ;[xi, yi] = [yi, xi]
      length = m
      stride *= p
    }
    if (xr !== re) {
      re.set(xr)
      im.set(xi)
    }
  }
}

/** Ventana de Hann periódica. */
export const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))

/** Índice de una señal de `length` muestras reflejada en sus extremos. */
function reflect(i: number, length: number): number {
  if (i < 0) return -i
  return i < length ? i : 2 * (length - 1) - i
}

/**
 * Espectro de un trozo estéreo tal como lo esperan los modelos MDX:
 * [izq. real, izq. imag., der. real, der. imag.] × `bins` frecuencias × `frames` instantes.
 * Los dos canales van en una sola transformada compleja, que cuesta la mitad.
 */
export class Spectrogram {
  readonly size: number
  private readonly fft: Fft
  private readonly window: Float64Array
  private readonly re: Float64Array
  private readonly im: Float64Array

  readonly nfft: number
  readonly hop: number
  readonly bins: number
  readonly frames: number

  constructor(nfft: number, hop: number, bins: number, frames: number) {
    this.nfft = nfft
    this.hop = hop
    this.bins = bins
    this.frames = frames
    /** Muestras de audio que entran en cada trozo. */
    this.size = hop * (frames - 1)
    this.fft = new Fft(nfft)
    this.window = hann(nfft)
    this.re = new Float64Array(nfft)
    this.im = new Float64Array(nfft)
  }

  forward(left: Float32Array, right: Float32Array, out: Float32Array) {
    const { nfft, hop, bins, frames, size, window, re, im } = this
    const half = nfft / 2
    for (let t = 0; t < frames; t++) {
      for (let i = 0; i < nfft; i++) {
        const at = reflect(t * hop - half + i, size)
        re[i] = left[at]! * window[i]!
        im[i] = right[at]! * window[i]!
      }
      this.fft.run(re, im)
      for (let f = 0; f < bins; f++) {
        const g = f === 0 ? 0 : nfft - f
        const at = f * frames + t
        out[at] = (re[f]! + re[g]!) / 2
        out[bins * frames + at] = (im[f]! - im[g]!) / 2
        out[2 * bins * frames + at] = (im[f]! + im[g]!) / 2
        out[3 * bins * frames + at] = (re[g]! - re[f]!) / 2
      }
    }
  }

  /** De vuelta a audio; las frecuencias por encima de `bins` quedan a cero. */
  inverse(spec: Float32Array, left: Float32Array, right: Float32Array) {
    const { nfft, hop, bins, frames, size, window, re, im } = this
    const half = nfft / 2
    const weight = new Float64Array(size)
    const l = new Float64Array(size)
    const r = new Float64Array(size)
    const plane = bins * frames
    for (let t = 0; t < frames; t++) {
      re.fill(0)
      im.fill(0)
      for (let f = 0; f < bins; f++) {
        const at = f * frames + t
        const lr = spec[at]!
        const li = spec[plane + at]!
        const rr = spec[2 * plane + at]!
        const ri = spec[3 * plane + at]!
        re[f] = lr - ri
        im[f] = li + rr
        if (f > 0) {
          re[nfft - f] = lr + ri
          im[nfft - f] = rr - li
        }
      }
      this.fft.run(re, im, true)
      for (let i = 0; i < nfft; i++) {
        const at = t * hop - half + i
        if (at < 0 || at >= size) continue
        l[at]! += (re[i]! / nfft) * window[i]!
        r[at]! += (im[i]! / nfft) * window[i]!
        weight[at]! += window[i]! * window[i]!
      }
    }
    for (let i = 0; i < size; i++) {
      const w = weight[i]! || 1
      left[i] = l[i]! / w
      right[i] = r[i]! / w
    }
  }
}
