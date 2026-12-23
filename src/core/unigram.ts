/**
 * Tokenizador de SentencePiece (modelo unigrama), el que usan los traductores Opus-MT. Parte el
 * texto en los trozos del vocabulario que sumen la mayor puntuación (Viterbi).
 */

/** Marca de principio de palabra. */
const SPACE = '▁'

export interface Vocabulary {
  /** El identificador de cada trozo es su posición en esta lista. */
  pieces: string[]
  ids: Map<string, number>
  scores: number[]
  /** Longitud del trozo más largo, para no probar cortes imposibles. */
  longest: number
  unknown: number
}

/** Lee la sección "model" de un tokenizer.json. */
export function vocabulary(model: { unk_id: number; vocab: [string, number][] }): Vocabulary {
  const pieces = model.vocab.map(([piece]) => piece)
  return {
    pieces,
    ids: new Map(pieces.map((piece, id) => [piece, id])),
    scores: model.vocab.map(([, score]) => score),
    longest: pieces.reduce((n, piece) => Math.max(n, piece.length), 1),
    unknown: model.unk_id
  }
}

/** Los especiales (fin, desconocido, relleno) nunca salen del texto de la persona. */
const special = (piece: string) => piece.length > 2 && piece.startsWith('<') && piece.endsWith('>')

function word(vocab: Vocabulary, text: string): number[] {
  const best: number[] = [0]
  const from: { start: number; id: number }[] = []
  const penalty = -100
  for (let end = 1; end <= text.length; end++) {
    best[end] = -Infinity
    for (let start = Math.max(0, end - vocab.longest); start < end; start++) {
      const piece = text.slice(start, end)
      let id = vocab.ids.get(piece)
      if (id !== undefined && special(piece)) id = undefined
      // Una letra que no está en el vocabulario cuenta como desconocida.
      if (id === undefined && end - start > 1) continue
      const score = best[start]! + (id === undefined ? penalty : vocab.scores[id]!)
      if (score > best[end]!) {
        best[end] = score
        from[end] = { start, id: id ?? vocab.unknown }
      }
    }
  }
  const ids: number[] = []
  for (let end = text.length; end > 0; end = from[end]!.start) ids.unshift(from[end]!.id)
  // Varias letras desconocidas seguidas cuentan como una.
  return ids.filter((id, i) => id !== vocab.unknown || ids[i - 1] !== vocab.unknown)
}

export function encode(vocab: Vocabulary, text: string): number[] {
  return text
    .normalize('NFKC')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((part) => word(vocab, SPACE + part))
}

export function decode(vocab: Vocabulary, ids: number[]): string {
  return ids
    .map((id) => vocab.pieces[id] ?? '')
    .filter((piece) => !special(piece))
    .join('')
    .replaceAll(SPACE, ' ')
    .trim()
}
