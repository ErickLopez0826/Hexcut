/**
 * Separa la voz del resto en un proceso aparte, que se cierra al terminar.
 * Argumentos: modelo, audio de entrada, salida de voz, salida del resto y "dml" o "cpu".
 * El audio es estéreo a 44,1 kHz en coma flotante de 32 bits, sin cabecera.
 */
import { open } from 'node:fs/promises'
import * as ort from 'onnxruntime-node'
import { Spectrogram } from '../core/dsp.ts'

/** Parámetros de UVR-MDX-NET Voc FT. */
const NFFT = 7680
const HOP = 1024
const BINS = 3072
const FRAMES = 256
const COMPENSATE = 1.021
const FRAME_BYTES = 8

async function main() {
  const [model, inputPath, voicePath, restPath, provider] = process.argv.slice(2) as [string, string, string, string, string]
  const create = (name: string) =>
    ort.InferenceSession.create(model, {
      executionProviders: [name],
      // DirectML no admite el plan de memoria fijo.
      enableMemPattern: false,
      executionMode: 'sequential',
      logSeverityLevel: 3
    })
  // La tarjeta gráfica es varias veces más rápida; si no puede, el procesador.
  let session = await create(provider).catch(() => create('cpu'))

  const spectrogram = new Spectrogram(NFFT, HOP, BINS, FRAMES)
  const size = spectrogram.size
  const trim = NFFT / 2
  const useful = size - 2 * trim

  const input = await open(inputPath, 'r')
  const voice = await open(voicePath, 'w')
  const rest = await open(restPath, 'w')
  const total = Math.floor((await input.stat()).size / FRAME_BYTES)

  const left = new Float32Array(size)
  const right = new Float32Array(size)
  const spec = new Float32Array(4 * BINS * FRAMES)
  const raw = new Float32Array(size * 2)
  for (let start = 0; start < total; start += useful) {
    // Cada trozo lleva un margen a cada lado que luego se descarta.
    const from = start - trim
    raw.fill(0)
    const offset = Math.max(0, -from)
    const count = Math.max(0, Math.min(size - offset, total - Math.max(0, from)))
    await input.read(Buffer.from(raw.buffer, offset * FRAME_BYTES, count * FRAME_BYTES), 0, count * FRAME_BYTES, Math.max(0, from) * FRAME_BYTES)
    for (let i = 0; i < size; i++) {
      left[i] = raw[2 * i]!
      right[i] = raw[2 * i + 1]!
    }
    spectrogram.forward(left, right, spec)
    // Las frecuencias más graves no llevan voz y confunden al modelo.
    for (let plane = 0; plane < 4; plane++) spec.fill(0, plane * BINS * FRAMES, plane * BINS * FRAMES + 3 * FRAMES)
    const feeds = { [session.inputNames[0]!]: new ort.Tensor('float32', spec, [1, 4, BINS, FRAMES]) }
    let result
    try {
      result = await session.run(feeds)
    } catch (error) {
      if (provider === 'cpu') throw error
      session = await create('cpu')
      result = await session.run(feeds)
    }
    spectrogram.inverse(result[session.outputNames[0]!]!.data as Float32Array, left, right)

    const length = Math.min(useful, total - start)
    const voiceOut = new Float32Array(length * 2)
    const restOut = new Float32Array(length * 2)
    for (let i = 0; i < length; i++) {
      const at = trim + i
      voiceOut[2 * i] = left[at]! * COMPENSATE
      voiceOut[2 * i + 1] = right[at]! * COMPENSATE
      restOut[2 * i] = raw[2 * at]! - voiceOut[2 * i]!
      restOut[2 * i + 1] = raw[2 * at + 1]! - voiceOut[2 * i + 1]!
    }
    await voice.write(Buffer.from(voiceOut.buffer))
    await rest.write(Buffer.from(restOut.buffer))
    process.stdout.write(`progress ${Math.min(1, (start + length) / total)}\n`)
  }
  await Promise.all([input.close(), voice.close(), rest.close()])
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    process.stderr.write(String((error as Error).message ?? error))
    process.exit(1)
  }
)
