/** Qué se puede traducir y por qué pasos. Los modelos van de un idioma a otro, casi siempre vía inglés. */

export const TRANSLATE_FROM = ['es', 'en', 'fr', 'de', 'it', 'pt', 'ja'] as const
/** El japonés solo como origen: el modelo hacia japonés no da un resultado aceptable. */
export const TRANSLATE_TO = ['es', 'en', 'fr', 'de', 'it', 'pt'] as const
export type SourceLanguage = (typeof TRANSLATE_FROM)[number]
export type TargetLanguage = (typeof TRANSLATE_TO)[number]

export const LANGUAGE_NAMES: Record<SourceLanguage, string> = {
  es: 'Español',
  en: 'Inglés',
  fr: 'Francés',
  de: 'Alemán',
  it: 'Italiano',
  pt: 'Portugués',
  ja: 'Japonés'
}

/** Los modelos necesarios, en orden: "es-en", "en-fr"… */
export function route(from: string, to: string): string[] {
  if (!(TRANSLATE_FROM as readonly string[]).includes(from)) throw new Error('Idioma de origen no disponible')
  if (!(TRANSLATE_TO as readonly string[]).includes(to)) throw new Error('Idioma de destino no disponible')
  if (from === to) throw new Error('Elige dos idiomas distintos')
  return [...(from === 'en' ? [] : [`${from}-en`]), ...(to === 'en' ? [] : [`en-${to}`])]
}

/** El traductor se come frases si le llegan dos juntas: van de una en una. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|(?<=[。！？])/)
    .map((part) => part.trim())
    .filter(Boolean)
}
