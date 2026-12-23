/** Fuentes y estilos de texto. Un estilo es solo un conjunto de propiedades. */
import type { TextStyle } from '../model.ts'

/** `pack` es el paquete de @fontsource que la incluye; sin él, es una fuente de Windows. */
export const FONTS: { family: string; pack?: string }[] = [
  ...[
    ['Montserrat', 'montserrat'],
    ['Poppins', 'poppins'],
    ['Oswald', 'oswald'],
    ['Anton', 'anton'],
    ['Bebas Neue', 'bebas-neue'],
    ['Archivo Black', 'archivo-black'],
    ['Russo One', 'russo-one'],
    ['Righteous', 'righteous'],
    ['Fredoka', 'fredoka'],
    ['Luckiest Guy', 'luckiest-guy'],
    ['Bangers', 'bangers'],
    ['Lobster', 'lobster'],
    ['Pacifico', 'pacifico'],
    ['Dancing Script', 'dancing-script'],
    ['Caveat', 'caveat'],
    ['Permanent Marker', 'permanent-marker'],
    ['Playfair Display', 'playfair-display'],
    ['Abril Fatface', 'abril-fatface'],
    ['Roboto Mono', 'roboto-mono'],
    ['Press Start 2P', 'press-start-2p']
  ].map(([family, pack]) => ({ family: family!, pack })),
  ...['Segoe UI', 'Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'].map(
    (family) => ({ family })
  )
]

export interface TextPreset {
  id: string
  name: string
  category: string
  sample: string
  style: Partial<TextStyle>
  /** Posición vertical al añadirlo. */
  y?: number
  animation?: { in?: string; out?: string; loop?: string }
}

/** Lo que un estilo deja sin indicar vuelve a este punto de partida. */
const base: Partial<TextStyle> = {
  fontFamily: 'Montserrat',
  fontSize: 80,
  color: '#ffffff',
  color2: null,
  bold: true,
  italic: false,
  background: null,
  outline: null,
  outlineWidth: 6,
  shadow: false,
  shadowColor: '#000000',
  glow: null,
  letterSpacing: 0,
  uppercase: false
}

type Row = [string, string, string, Partial<TextStyle>, Omit<TextPreset, 'id' | 'name' | 'category' | 'sample' | 'style'>?]
const group = (category: string, rows: Row[]): TextPreset[] =>
  rows.map(([id, name, sample, style, extra]) => ({ id, name, category, sample, style: { ...base, ...style }, ...extra }))

const lower = { y: 0.36 }

export const TEXT_PRESETS: TextPreset[] = [
  ...group('Títulos', [
    ['title', 'Título grande', 'Título grande', { fontSize: 110, shadow: true }],
    ['impact', 'Impacto', 'IMPACTO', { fontFamily: 'Anton', fontSize: 140, bold: false, uppercase: true, shadow: true }],
    ['poster', 'Cartel', 'CARTEL', { fontFamily: 'Bebas Neue', fontSize: 160, bold: false, letterSpacing: 6 }],
    ['elegant', 'Elegante', 'Elegante', { fontFamily: 'Playfair Display', fontSize: 100, bold: false, italic: true }],
    ['editorial', 'Revista', 'Revista', { fontFamily: 'Abril Fatface', fontSize: 120, bold: false }],
    ['heavy', 'Macizo', 'MACIZO', { fontFamily: 'Archivo Black', fontSize: 120, bold: false, uppercase: true }],
    ['tech', 'Tecnológico', 'FUTURO', { fontFamily: 'Russo One', fontSize: 100, bold: false, letterSpacing: 8, uppercase: true }],
    ['spaced', 'Espaciado', 'ESPACIADO', { fontSize: 56, bold: false, letterSpacing: 24, uppercase: true }],
    ['kicker', 'Antetítulo', 'CAPÍTULO 1', { fontFamily: 'Oswald', fontSize: 48, color: '#35e0b4', letterSpacing: 10, uppercase: true }, { y: -0.2 }]
  ]),
  ...group('Color y degradado', [
    ['sunset', 'Atardecer', 'Atardecer', { fontFamily: 'Poppins', fontSize: 100, color: '#ffd166', color2: '#ef476f', shadow: true }],
    ['ocean', 'Océano', 'Océano', { fontFamily: 'Poppins', fontSize: 100, color: '#7df9ff', color2: '#2563eb', shadow: true }],
    ['aurora', 'Aurora', 'AURORA', { fontFamily: 'Anton', fontSize: 130, bold: false, color: '#35e0b4', color2: '#8b5cf6' }],
    ['gold', 'Oro', 'ORO', { fontFamily: 'Archivo Black', fontSize: 130, bold: false, color: '#fff1a8', color2: '#b8860b', outline: '#3a2a00', outlineWidth: 4 }],
    ['candy', 'Caramelo', 'Caramelo', { fontFamily: 'Fredoka', fontSize: 110, color: '#ffb3d9', color2: '#ff5fa2', outline: '#ffffff', outlineWidth: 10, shadow: true }],
    ['fire', 'Fuego', 'FUEGO', { fontFamily: 'Bangers', fontSize: 140, bold: false, color: '#ffe600', color2: '#ff3d00', outline: '#3b0a00', outlineWidth: 8 }],
    ['lime', 'Lima', 'LIMA', { fontFamily: 'Russo One', fontSize: 110, bold: false, color: '#d9ff47', color2: '#22c55e' }],
    ['silver', 'Plata', 'PLATA', { fontFamily: 'Oswald', fontSize: 120, color: '#ffffff', color2: '#8a94a6', shadow: true }]
  ]),
  ...group('Neón y brillo', [
    ['neon-cyan', 'Neón cian', 'Neón', { fontFamily: 'Righteous', fontSize: 110, bold: false, color: '#eaffff', glow: '#00e5ff' }],
    ['neon-pink', 'Neón rosa', 'Neón', { fontFamily: 'Pacifico', fontSize: 100, bold: false, color: '#fff0f8', glow: '#ff2d95' }],
    ['neon-green', 'Neón verde', 'EN VIVO', { fontFamily: 'Bebas Neue', fontSize: 130, bold: false, color: '#f0fff4', glow: '#22ff77', letterSpacing: 4 }],
    ['neon-violet', 'Neón violeta', 'Noche', { fontFamily: 'Lobster', fontSize: 120, bold: false, color: '#f5f0ff', glow: '#8b5cf6' }],
    ['halo', 'Halo', 'Halo', { fontSize: 100, glow: '#ffffff' }],
    ['ember', 'Brasa', 'BRASA', { fontFamily: 'Anton', fontSize: 120, bold: false, color: '#fff3e0', glow: '#ff6a00' }]
  ]),
  ...group('Contorno y sombra', [
    ['outline', 'Con contorno', 'Destacado', { fontSize: 90, outline: '#000000', outlineWidth: 10 }],
    ['meme', 'Meme', 'CUANDO COMPILA', { fontFamily: 'Impact', fontSize: 90, bold: false, outline: '#000000', outlineWidth: 12, uppercase: true }, { y: -0.36 }],
    ['comic', 'Cómic', '¡PUM!', { fontFamily: 'Bangers', fontSize: 150, bold: false, color: '#ffe600', outline: '#111111', outlineWidth: 14, shadow: true }],
    ['sticker', 'Pegatina', 'Pegatina', { fontFamily: 'Luckiest Guy', fontSize: 100, bold: false, color: '#111111', outline: '#ffffff', outlineWidth: 18, shadow: true }],
    ['retro-pop', 'Pop retro', 'RETRO', { fontFamily: 'Righteous', fontSize: 120, bold: false, color: '#ffcf33', shadow: true, shadowColor: '#e63946' }],
    ['long-shadow', 'Sombra de color', 'Sombra', { fontFamily: 'Archivo Black', fontSize: 110, bold: false, shadow: true, shadowColor: '#2563eb' }],
    ['pixel', 'Videojuego', 'NIVEL 1', { fontFamily: 'Press Start 2P', fontSize: 60, bold: false, color: '#7cff6b', outline: '#0b3d0b', outlineWidth: 8 }]
  ]),
  ...group('Rótulos', [
    ['lower-third', 'Rótulo oscuro', 'Nombre o lugar', { fontSize: 44, background: '#14171d' }, lower],
    ['lower-light', 'Rótulo claro', 'Nombre o lugar', { fontSize: 44, color: '#14171d', background: '#ffffff' }, lower],
    ['lower-accent', 'Rótulo turquesa', 'Nombre o lugar', { fontSize: 44, color: '#052019', background: '#35e0b4' }, lower],
    ['lower-red', 'Última hora', 'ÚLTIMA HORA', { fontFamily: 'Oswald', fontSize: 52, background: '#d61f32', uppercase: true }, lower],
    ['lower-yellow', 'Aviso', '¡OJO!', { fontFamily: 'Archivo Black', fontSize: 56, bold: false, color: '#111111', background: '#ffd60a' }, lower],
    ['price', 'Precio', '$ 99', { fontFamily: 'Anton', fontSize: 90, bold: false, background: '#7c3aed' }, { y: 0.25 }],
    ['chapter', 'Capítulo', 'Parte 2', { fontFamily: 'Poppins', fontSize: 52, background: '#1f2937', letterSpacing: 4 }, { y: -0.36 }]
  ]),
  ...group('Subtítulos', [
    ['subtitle', 'Clásico', 'Subtítulo aquí', { fontSize: 48, bold: false, shadow: true }, lower],
    ['subtitle-box', 'Con caja', 'Subtítulo aquí', { fontSize: 46, bold: false, background: '#000000' }, lower],
    ['subtitle-bold', 'Viral', 'MIRA ESTO', { fontSize: 72, outline: '#000000', outlineWidth: 12, uppercase: true }, { y: 0.24 }],
    ['subtitle-yellow', 'Amarillo', 'Subtítulo aquí', { fontSize: 58, color: '#ffe600', outline: '#000000', outlineWidth: 9 }, lower],
    ['subtitle-mono', 'Terminal', '> escribiendo', { fontFamily: 'Roboto Mono', fontSize: 42, color: '#7cff6b', background: '#0b0f0c' }, lower]
  ]),
  ...group('A mano', [
    ['script', 'Firma', 'Mi historia', { fontFamily: 'Dancing Script', fontSize: 110 }],
    ['notes', 'Apunte', 'Nota rápida', { fontFamily: 'Caveat', fontSize: 90 }],
    ['marker', 'Rotulador', '¡IMPORTANTE!', { fontFamily: 'Permanent Marker', fontSize: 90, bold: false, color: '#ffd60a', shadow: true }],
    ['wedding', 'Celebración', 'Felicidades', { fontFamily: 'Pacifico', fontSize: 100, bold: false, color: '#ffe8ef', shadow: true }]
  ]),
  ...group('Animados', [
    ['typing', 'Escribiéndose', 'Érase una vez…', { fontFamily: 'Roboto Mono', fontSize: 58 }, { animation: { in: 'typewriter' } }],
    ['word-by-word', 'Palabra a palabra', 'una idea a la vez', { fontSize: 72, outline: '#000000', outlineWidth: 8 }, { animation: { in: 'words' } }],
    ['pop-title', 'Título que salta', '¡Hola!', { fontFamily: 'Fredoka', fontSize: 130, color: '#35e0b4' }, { animation: { in: 'pop', out: 'fade' } }],
    ['rise-title', 'Título que sube', 'Bienvenidos', { fontFamily: 'Poppins', fontSize: 100, shadow: true }, { animation: { in: 'rise', out: 'fade' } }],
    ['bounce-title', 'Título que rebota', '¡Sorpresa!', { fontFamily: 'Luckiest Guy', fontSize: 110, bold: false, color: '#ff5fa2' }, { animation: { in: 'bounce' } }],
    ['subscribe', 'Suscríbete', 'SUSCRÍBETE', { fontFamily: 'Oswald', fontSize: 60, background: '#e11d48' }, { y: 0.34, animation: { in: 'pop', loop: 'pulse', out: 'fade' } }]
  ])
]
