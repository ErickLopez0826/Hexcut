/**
 * Genera src/main/translate-manifest.json: la versión fija, el tamaño y la suma SHA-256 de cada
 * modelo de traducción (Opus-MT, Apache-2.0, convertidos a ONNX). Uso: node scripts/translators.mjs
 */
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'

/** Las revisiones probadas; para actualizar una, cambiar aquí su commit. */
const MODELS = {
  'es-en': ['es-en', 'eadfd7c658a9d8929ac3b8e996b68a68e2c7d480'],
  'en-es': ['en-es', '4b002a4c7edd54a7ced58877258b87f7efd3f892'],
  'fr-en': ['fr-en', '6b166a1827'],
  'en-fr': ['en-fr', '28726206f80896b90035bd99cccd5cc1e151f916'],
  'de-en': ['de-en', '399dfd6870'],
  'en-de': ['en-de', '1ca130c44c'],
  'it-en': ['it-en', 'fd0b89b9c0'],
  'en-it': ['en-it', '075406e3c8'],
  'pt-en': ['ROMANCE-en', 'f60feaabe8'],
  'en-pt': ['en-ROMANCE', '9d2ba69ac8'],
  'ja-en': ['ja-en', '1a906cfaaf']
}

const json = async (url) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response.json()
}

const manifest = {}
for (const [pair, [name, wanted]] of Object.entries(MODELS)) {
  const repo = `Xenova/opus-mt-${name}`
  const revision = (await json(`https://huggingface.co/api/models/${repo}/revision/${wanted}`)).sha
  const base = `https://huggingface.co/${repo}/resolve/${revision}`
  const tree = await json(`https://huggingface.co/api/models/${repo}/tree/${revision}?recursive=true`)
  const file = async (path, part) => {
    const entry = tree.find((f) => f.path === path)
    let sha256 = entry.lfs?.oid
    // Los archivos pequeños no traen suma: se descarga y se calcula.
    if (!sha256) {
      const data = Buffer.from(await (await fetch(`${base}/${path}`)).arrayBuffer())
      sha256 = createHash('sha256').update(data).digest('hex')
    }
    return { file: `${name}.${part}`, url: `${base}/${path}`, size: entry.size, sha256 }
  }
  const config = await json(`${base}/config.json`)
  manifest[pair] = {
    end: config.eos_token_id,
    start: config.decoder_start_token_id,
    // Los modelos de varias lenguas romances reciben el idioma de destino como primer trozo.
    ...(name === 'en-ROMANCE' && { prefix: '>>pt<<' }),
    tokenizer: await file('tokenizer.json', 'tokenizer.json'),
    encoder: await file('onnx/encoder_model_quantized.onnx', 'encoder.onnx'),
    decoder: await file('onnx/decoder_model_quantized.onnx', 'decoder.onnx')
  }
  console.log(pair, repo, revision.slice(0, 10))
}
writeFileSync('src/main/translate-manifest.json', JSON.stringify(manifest, null, 2) + '\n')
