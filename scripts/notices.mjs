/**
 * Junta los textos de licencia de todo lo que va dentro de la app en
 * build/THIRD_PARTY_LICENSES.txt, que el instalador incluye. Uso: node scripts/notices.mjs
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const app = JSON.parse(readFileSync('package.json', 'utf8'))
/** Dependencias de desarrollo que acaban dentro de la interfaz compilada. */
const BUNDLED = [
  'react', 'react-dom', 'pixi.js', 'pixi-filters', 'mediabunny', 'lucide-react', 'zustand', 'gl-transitions',
  ...Object.keys(app.devDependencies).filter((name) => name.startsWith('@fontsource/'))
]

/** La carpeta de un paquete, buscándola como lo haría Node desde `from`. */
function locate(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const found = join(dir, 'node_modules', name)
    if (existsSync(join(found, 'package.json'))) return found
    if (dirname(dir) === dir) return null
  }
}

const seen = new Map()
const pending = [...Object.keys(app.dependencies), ...BUNDLED].map((name) => [name, process.cwd()])
while (pending.length) {
  const [name, from] = pending.pop()
  const dir = locate(name, from)
  if (!dir || seen.has(dir)) continue
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  seen.set(dir, manifest)
  for (const child of Object.keys(manifest.dependencies ?? {})) pending.push([child, dir])
}

const parts = [...seen]
  .filter(([, m]) => !m.name.startsWith('@types/'))
  .sort((a, b) => a[1].name.localeCompare(b[1].name))
  .map(([dir, m]) => {
    const texts = readdirSync(dir)
      .filter((file) => /^(licen[cs]e|copying|notice)/i.test(file))
      .map((file) => readFileSync(join(dir, file), 'utf8').trim())
    // Los paquetes de ONNX Runtime no traen el archivo, pero su licencia es la MIT de Microsoft.
    if (!texts.length && m.name.startsWith('onnxruntime-')) {
      texts.push(readFileSync('LICENSE', 'utf8').replace(/Copyright \(c\).*/, 'Copyright (c) Microsoft Corporation').trim())
    }
    return `${'='.repeat(78)}\n${m.name} ${m.version} (${m.license ?? 'ver texto'})\n\n${texts.join('\n\n') || 'El paquete no incluye el texto de su licencia.'}\n`
  })

writeFileSync('build/THIRD_PARTY_LICENSES.txt', `Licencias de lo que incluye Hexcut.\n\n${parts.join('\n')}`)
console.log(`${parts.length} paquetes`)
