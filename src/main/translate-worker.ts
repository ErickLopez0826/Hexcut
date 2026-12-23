/**
 * Traduce en un proceso aparte, que se cierra al terminar y devuelve la memoria.
 * Argumentos: un JSON con los pasos (modelos) y las frases, y el archivo donde dejar el resultado.
 */
import { readFile, writeFile } from 'node:fs/promises'
import * as ort from 'onnxruntime-node'
import { sentences } from '../core/translation.ts'
import { decode, encode, vocabulary } from '../core/unigram.ts'

export interface TranslateStep {
  tokenizer: string
  encoder: string
  decoder: string
  /** Identificadores de fin de frase y de arranque del decodificador. */
  end: number
  start: number
  prefix?: string
}

const options: ort.InferenceSession.SessionOptions = { executionProviders: ['cpu'], logSeverityLevel: 3 }
const tensor = (ids: number[]) => new ort.Tensor('int64', BigInt64Array.from(ids, (id) => BigInt(id)), [1, ids.length])

async function load(step: TranslateStep) {
  const vocab = vocabulary((JSON.parse(await readFile(step.tokenizer, 'utf8')) as { model: Parameters<typeof vocabulary>[0] }).model)
  const encoder = await ort.InferenceSession.create(step.encoder, options)
  const decoder = await ort.InferenceSession.create(step.decoder, options)
  const prefix = step.prefix ? [vocab.ids.get(step.prefix)!] : []

  /** Una frase, palabra a palabra, eligiendo siempre la más probable. */
  const sentence = async (text: string): Promise<string> => {
    const input = [...prefix, ...encode(vocab, text), step.end]
    const mask = tensor(input.map(() => 1))
    const hidden = (await encoder.run({ input_ids: tensor(input), attention_mask: mask }))['last_hidden_state']!
    const output = [step.start]
    while (output.length < input.length * 3 + 12) {
      const result = await decoder.run({ input_ids: tensor(output), encoder_hidden_states: hidden, encoder_attention_mask: mask })
      const logits = result['logits']!
      const size = logits.dims[2]!
      const row = (logits.data as Float32Array).subarray((output.length - 1) * size, output.length * size)
      let next = step.end
      for (let i = 0; i < size; i++) if (i !== step.start && row[i]! > row[next]!) next = i
      // Cuatro veces seguidas lo mismo es que se ha quedado en bucle.
      if (next === step.end || output.slice(-3).every((id) => id === next)) break
      output.push(next)
    }
    return decode(vocab, output.slice(1))
  }
  return { sentence, release: () => Promise.all([encoder.release(), decoder.release()]) }
}

async function main() {
  const [inputPath, outputPath] = process.argv.slice(2) as [string, string]
  const job = JSON.parse(await readFile(inputPath, 'utf8')) as { steps: TranslateStep[]; texts: string[] }
  let texts = job.texts
  for (const [index, step] of job.steps.entries()) {
    const model = await load(step)
    // Los subtítulos repiten frases ("sí", "vamos"): se traducen una vez.
    const known = new Map<string, string>()
    const translated: string[] = []
    for (const [i, text] of texts.entries()) {
      const parts: string[] = []
      for (const part of sentences(text)) {
        const done = known.get(part) ?? (await model.sentence(part))
        known.set(part, done)
        parts.push(done)
      }
      translated.push(parts.join(' '))
      process.stdout.write(`progress ${(index + (i + 1) / texts.length) / job.steps.length}\n`)
    }
    texts = translated
    await model.release()
  }
  await writeFile(outputPath, JSON.stringify(texts))
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    process.stderr.write(String((error as Error).message ?? error))
    process.exit(1)
  }
)
