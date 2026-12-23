// Genera build/icon.png: el hexágono de Hexcut con un corte diagonal. Uso: node scripts/icon.mjs
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const SIZE = 512
const SS = 3 // muestras por píxel y eje, para suavizar bordes

const inHex = (x, y, r) => {
  const dx = Math.abs(x - SIZE / 2)
  const dy = Math.abs(y - SIZE / 2)
  return dx <= (r * Math.sqrt(3)) / 2 && dy <= r - dx / Math.sqrt(3)
}
const color = (x, y) => {
  if (!inHex(x, y, 244)) return null
  if (!inHex(x, y, 176)) return [53, 224, 180]
  // El corte: una banda diagonal que separa las dos mitades.
  const d = (x - SIZE / 2) * 0.5 + (y - SIZE / 2) * 0.866
  return Math.abs(d) < 17 ? [14, 16, 20] : [53, 224, 180]
}
const background = [14, 16, 20]

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1))
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let i = 0; i < SS; i++) {
      for (let j = 0; j < SS; j++) {
        const px = x + (i + 0.5) / SS
        const py = y + (j + 0.5) / SS
        const c = color(px, py) ?? (inHex(px, py, 254) ? background : null)
        if (c) { r += c[0]; g += c[1]; b += c[2]; a++ }
      }
    }
    const o = y * (SIZE * 4 + 1) + 1 + x * 4
    if (a) raw.set([r / a, g / a, b / a, (a / (SS * SS)) * 255], o)
  }
}

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}
const header = Buffer.alloc(13)
header.writeUInt32BE(SIZE, 0)
header.writeUInt32BE(SIZE, 4)
header.set([8, 6, 0, 0, 0], 8)
writeFileSync(
  'build/icon.png',
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
)
