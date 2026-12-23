/**
 * Calcula la máscara de "qué es primer plano" de una imagen. Corre en un proceso aparte:
 * la inferencia bloquea el hilo y puede pedir varios gigas, que así se devuelven al terminar.
 *
 * Argumentos: modelo.onnx entrada.rgb salida.gray (imágenes crudas de SIZE×SIZE).
 */
import { readFile, writeFile } from 'node:fs/promises'
import * as ort from 'onnxruntime-node'

const SIZE = 1024
const [modelPath, inputPath, outputPath, kind] = process.argv.slice(2) as [string, string, string, 'fast' | 'best']

async function main() {
  const rgb = await readFile(inputPath)
  // Cada red se entrenó con su propia normalización.
  const mean = kind === 'fast' ? [0.5, 0.5, 0.5] : [0.485, 0.456, 0.406]
  const std = kind === 'fast' ? [1, 1, 1] : [0.229, 0.224, 0.225]
  const pixels = SIZE * SIZE
  const input = new Float32Array(3 * pixels)
  for (let i = 0; i < pixels; i++) {
    for (let c = 0; c < 3; c++) input[c * pixels + i] = (rgb[i * 3 + c]! / 255 - mean[c]!) / std[c]!
  }
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
    enableCpuMemArena: false,
    enableMemPattern: false,
    logSeverityLevel: 3
  })
  const result = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
  const output = result[session.outputNames[0]!]!.data as Float32Array
  // ISNet ya da probabilidades (se estiran al rango completo); BiRefNet, valores sin escalar.
  let low = Infinity
  let high = -Infinity
  if (kind === 'fast') {
    for (let i = 0; i < pixels; i++) {
      low = Math.min(low, output[i]!)
      high = Math.max(high, output[i]!)
    }
  }
  const mask = Buffer.alloc(pixels)
  for (let i = 0; i < pixels; i++) {
    const value = kind === 'fast' ? (output[i]! - low) / (high - low || 1) : 1 / (1 + Math.exp(-output[i]!))
    mask[i] = Math.round(value * 255)
  }
  await writeFile(outputPath, mask)
  await session.release()
}

main().then(
  () => process.exit(0),
  (error: Error) => {
    process.stderr.write(error.message)
    process.exit(1)
  }
)
