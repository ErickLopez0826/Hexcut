// Página que dibuja las miniaturas de transiciones y efectos en hojas. La usa thumbnails.mjs.
import { EFFECT_CATALOG } from '../src/core/catalog/effects.ts'
import { TRANSITION_CATALOG } from '../src/core/catalog/transitions.ts'
import { drawEffect, drawTransition, PREVIEW_HEIGHT, PREVIEW_WIDTH } from '../src/renderer/previews.ts'

const COLUMNS = 16

async function sheet(ids: string[], draw: (context: CanvasRenderingContext2D, id: string) => unknown) {
  const rows = Math.ceil(ids.length / COLUMNS)
  const full = document.createElement('canvas')
  full.width = COLUMNS * PREVIEW_WIDTH
  full.height = rows * PREVIEW_HEIGHT
  const tile = document.createElement('canvas')
  tile.width = PREVIEW_WIDTH
  tile.height = PREVIEW_HEIGHT
  const context = tile.getContext('2d')!
  for (const [i, id] of ids.entries()) {
    await draw(context, id)
    full.getContext('2d')!.drawImage(tile, (i % COLUMNS) * PREVIEW_WIDTH, Math.floor(i / COLUMNS) * PREVIEW_HEIGHT)
    if (i % 25 === 24) await new Promise((done) => setTimeout(done))
  }
  return { image: full.toDataURL('image/webp', 0.82), columns: COLUMNS, rows, ids }
}

async function main() {
  const result = {
    // A mitad de camino un fundido por negro no enseña nada: se toma antes.
    transitions: await sheet(TRANSITION_CATALOG.map((t) => t.id), (c, id) => drawTransition(c, id, id === 'fade' ? 0.3 : 0.5)),
    effects: await sheet(EFFECT_CATALOG.map((e) => e.id), (c, id) => drawEffect(c, id, 0.35, 0.6))
  }
  Object.assign(window, { result })
}

void main()
