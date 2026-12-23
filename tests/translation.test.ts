import { describe, expect, it } from 'vitest'
import { route, sentences } from '../src/core/translation.ts'
import { decode, encode, vocabulary } from '../src/core/unigram.ts'
import manifest from '../src/main/translate-manifest.json' with { type: 'json' }
import { TRANSLATE_FROM, TRANSLATE_TO } from '../src/core/translation.ts'

const vocab = vocabulary({
  unk_id: 1,
  vocab: [['</s>', 0], ['<unk>', 0], ['▁ho', -2], ['la', -2], ['▁hola', -3], ['▁', -4], ['h', -9], ['o', -9], ['!', -3]]
})

describe('tokenizador', () => {
  it('elige los trozos con mejor puntuación', () => {
    expect(encode(vocab, 'hola hola!')).toEqual([4, 4, 8])
  })

  it('lo que no conoce es un solo desconocido y los especiales no salen del texto', () => {
    expect(encode(vocab, 'zzz')).toEqual([5, 1])
    expect(encode(vocab, '</s>')).not.toContain(0)
  })

  it('reconstruye el texto', () => {
    expect(decode(vocab, [4, 4, 8, 0])).toBe('hola hola!')
  })
})

describe('rutas de traducción', () => {
  it('pasa por el inglés cuando hace falta', () => {
    expect(route('es', 'en')).toEqual(['es-en'])
    expect(route('en', 'fr')).toEqual(['en-fr'])
    expect(route('es', 'fr')).toEqual(['es-en', 'en-fr'])
    expect(() => route('es', 'es')).toThrow()
    expect(() => route('es', 'ja')).toThrow()
  })

  it('tiene un modelo para cada combinación que ofrece', () => {
    for (const from of TRANSLATE_FROM) {
      for (const to of TRANSLATE_TO) {
        if (from !== to) for (const pair of route(from, to)) expect(manifest).toHaveProperty([pair])
      }
    }
  })

  it('traduce frase a frase', () => {
    expect(sentences('Hola. ¿Qué tal? Bien')).toEqual(['Hola.', '¿Qué tal?', 'Bien'])
  })
})
