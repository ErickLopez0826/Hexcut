/**
 * Descarga los efectos de sonido CC0 de EvolveCut/evolvecut-packs, comprueba su hash,
 * los convierte a Opus y genera el catálogo. Uso: node scripts/sounds.mjs
 *
 * Los originales son de Kenney y rubberduck (CC0) y sonidos sintetizados (CC0).
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = 'https://github.com/EvolveCut/evolvecut-packs'
/** Versión fijada del índice: sin esto el contenido podría cambiar por debajo. */
const COMMIT = process.env['HEXCUT_SOUNDS_REF'] ?? '52764368ff11008dd922ef44e6c5490dd1c84d33'
const INDEX = `https://raw.githubusercontent.com/EvolveCut/evolvecut-packs/${COMMIT}/index.json`
const ASSETS = `${REPO}/releases/download/assets`

const CATEGORIES = {
  whoosh: 'Whoosh',
  sweep: 'Barrido',
  riser: 'Tensión',
  rise: 'Subida',
  swell: 'Crescendo',
  impact: 'Golpe',
  boom: 'Boom',
  'sub-drop': 'Bajón grave',
  drop: 'Caída',
  pop: 'Pop',
  click: 'Clic',
  notify: 'Aviso',
  ambience: 'Ambiente',
  bed: 'Fondo'
}

const root = join(import.meta.dirname, '..')
const out = join(root, 'resources', 'sounds')
const catalog = join(root, 'src', 'core', 'catalog', 'sounds.json')

const get = async (url) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

const index = JSON.parse(await get(INDEX))
const packs = index.packs.filter((p) => p.kind === 'sound' && p.id.startsWith('emile/'))
const work = mkdtempSync(join(tmpdir(), 'hexcut-sounds-'))
const tar = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe')

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const items = []

for (const pack of packs) {
  if (pack.licence !== 'CC0-1.0' || pack.sources?.some((s) => s.licence !== 'CC0-1.0')) {
    throw new Error(`${pack.id} no es CC0`)
  }
  // Solo el nombre: un índice manipulado no puede escribir fuera de la carpeta.
  const id = pack.id.slice('emile/'.length)
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Nombre no admitido: ${pack.id}`)
  const tag = id.replace(/-\d+$/, '')
  if (!CATEGORIES[tag]) continue
  const file = pack.files.find((f) => f.asset?.endsWith('-sound.zip'))
  const zip = await get(`${ASSETS}/${encodeURIComponent(file.asset)}`)
  const hash = createHash('sha256').update(zip).digest('hex')
  if (hash !== file.sha256) throw new Error(`Hash incorrecto en ${file.asset}`)

  const dir = join(work, id)
  mkdirSync(dir)
  writeFileSync(join(dir, 'p.zip'), zip)
  execFileSync(tar, ['-xf', join(dir, 'p.zip'), '-C', dir, 'sound.wav'])
  const target = join(out, `${id}.ogg`)
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(dir, 'sound.wav'), '-c:a', 'libopus', '-b:a', '112k', target])
  const duration = Number(
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', target]).toString()
  )
  items.push({
    id,
    category: CATEGORIES[tag],
    name: `${CATEGORIES[tag]} ${Number(id.match(/(\d+)$/)?.[1] ?? items.length + 1)}`,
    duration: Math.round(duration * 1000) / 1000,
    source: pack.sources?.[0]?.name ?? 'Sintetizado (EvolveCut)'
  })
  process.stdout.write('.')
}

const order = Object.values(CATEGORIES)
items.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.id.localeCompare(b.id))
writeFileSync(catalog, JSON.stringify(items, null, 1) + '\n')
writeFileSync(
  join(out, 'LICENCIA.txt'),
  `Efectos de sonido publicados bajo CC0 1.0 (dominio público).\nOrigen: ${REPO}\nFuentes: ${[...new Set(items.map((i) => i.source))].join('; ')}\nhttps://creativecommons.org/publicdomain/zero/1.0/\n`
)
rmSync(work, { recursive: true, force: true })
console.log(`\n${items.length} sonidos en ${out}`)
