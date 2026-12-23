/**
 * De lo que oye whisper a subtítulos. Se le entrega solo la voz (los tramos sin ella se
 * quitan antes), así que aquí se devuelven las palabras a su tiempo real y se agrupan.
 */
export interface Word {
  start: number
  end: number
  text: string
}

/** Tramo con voz: dónde está en el audio original y dónde quedó en el audio recortado. */
export interface Region {
  start: number
  end: number
  at: number
}

export interface Caption {
  start: number
  end: number
  text: string
}

const MAX_CHARS = 42
const MAX_SECONDS = 5
/** Con más silencio que esto entre dos palabras empieza otro subtítulo. */
const PAUSE = 0.8
const MIN_SECONDS = 0.7

/** Une los tramos muy próximos y les da un pequeño margen para no comerse sílabas. */
export function mergeRegions(found: { start: number; end: number }[], duration: number, pad = 0.2, join = 0.4): Region[] {
  const merged: { start: number; end: number }[] = []
  for (const r of [...found].sort((a, b) => a.start - b.start)) {
    const start = Math.max(0, r.start - pad)
    const end = Math.min(duration, r.end + pad)
    const last = merged.at(-1)
    if (last && start - last.end <= join) last.end = Math.max(last.end, end)
    else if (end > start) merged.push({ start, end })
  }
  return merged.map((r) => ({ ...r, at: 0 }))
}

/** Momento del audio original que corresponde a un instante del recortado. */
function original(time: number, region: Region) {
  return region.start + Math.min(region.end - region.start, Math.max(0, time - region.at))
}

/** Tramo del audio recortado donde cae una palabra (el más cercano si cae en la separación). */
function regionOf(time: number, regions: Region[]): number {
  let best = 0
  let distance = Infinity
  regions.forEach((r, i) => {
    const d = Math.max(r.at - time, time - (r.at + r.end - r.start), 0)
    if (d < distance) [best, distance] = [i, d]
  })
  return best
}

export function placeWords(words: Word[], regions: Region[]): Word[] {
  if (!regions.length) return words
  return words.map((w) => {
    const region = regions[regionOf((w.start + w.end) / 2, regions)]!
    const start = original(w.start, region)
    return { text: w.text, start, end: Math.max(start + 0.05, original(w.end, region)) }
  })
}

/** Solo signos, anotaciones como [Música] o créditos que whisper se inventa. */
const isNoise = (text: string) =>
  !/[\p{L}\p{N}]/u.test(text) || /^[[(*♪].*[\])*♪]$/.test(text) || /amara\.org/i.test(text)

export function toCaptions(words: Word[]): Caption[] {
  const captions: Caption[] = []
  let current: Caption | null = null
  for (const word of words) {
    const text = word.text.trim()
    if (!text) continue
    const punctuation = !/[\p{L}\p{N}]/u.test(text)
    if (
      current &&
      (punctuation ||
        (word.start - current.end <= PAUSE &&
          current.text.length + text.length + 1 <= MAX_CHARS &&
          word.end - current.start <= MAX_SECONDS &&
          !/[.?!…]$/.test(current.text)))
    ) {
      current.text += punctuation ? text : ` ${text}`
      current.end = Math.max(current.end, word.end)
    } else if (!punctuation) {
      current = { start: word.start, end: word.end, text }
      captions.push(current)
    }
  }
  const useful = captions.filter((c) => !isNoise(c.text))
  // Los muy breves se alargan para que dé tiempo a leerlos, sin pisar el siguiente.
  return useful.map((c, i) => ({
    ...c,
    end: Math.max(c.end, Math.min(c.start + MIN_SECONDS, useful[i + 1]?.start ?? Infinity))
  }))
}
