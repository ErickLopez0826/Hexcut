// Genera el índice de transiciones a partir de gl-transitions. Uso: node scripts/catalog.mjs
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const all = createRequire(import.meta.url)('gl-transitions')
const list = all
  // Las que piden una imagen auxiliar no sirven sin ella.
  .filter((t) => !/uniform\s+sampler2D/.test(t.glsl))
  .map((t) => ({ name: t.name, tags: t.tags ?? [], types: t.paramsTypes, params: t.defaultParams }))
writeFileSync(new URL('../src/core/catalog/gl-transitions.json', import.meta.url), JSON.stringify(list))
console.log(`${list.length} transiciones`)
