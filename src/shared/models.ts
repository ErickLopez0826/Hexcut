/** Modelos que se pueden elegir en el chat. */

export type AiProvider = 'claude' | 'gemini'

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]

export const EFFORT_LABELS: Record<Effort, string> = {
  low: 'Bajo',
  medium: 'Medio',
  high: 'Alto',
  xhigh: 'Muy alto',
  max: 'Máximo'
}

export interface AiModel {
  id: string
  name: string
  efforts: Effort[]
  /** Una línea para ayudar a elegir. */
  note: string
  /** El que viene elegido: el de mejor relación entre calidad y precio de su IA. */
  preferred?: boolean
}

export type ModelCatalog = Record<AiProvider, AiModel[]>

export interface ModelChoice {
  model: string
  effort: Effort
}

/** De cada familia de Gemini, la que viene elegida (ver `tests/e2e/video-bench.mjs`). */
const GEMINI_PREFERRED = 'hydrogen'

/** Modelos de Claude Code. Los nombres los fija Anthropic; el CLI no permite consultarlos. */
export const CLAUDE_MODELS: AiModel[] = [
  { id: 'claude-fable-5-2', name: 'Fable 5.2', efforts: [...EFFORTS], note: 'La más capaz. Lenta y la que más gasta' },
  { id: 'claude-opus-5-6', name: 'Opus 5.6', efforts: [...EFFORTS], note: 'Muy capaz para ediciones largas' },
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6', efforts: [...EFFORTS], note: 'Rápida y capaz. Gasta la mitad que Opus', preferred: true },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', efforts: [...EFFORTS], note: 'La más rápida y barata. Para cambios sencillos' }
]

const GEMINI_NOTES: Record<string, string> = {
  carbon: 'La más capaz de Gemini',
  neon: 'Equilibrio entre calidad y rapidez',
  hydrogen: 'Rápida y económica',
  helium: 'La más ligera. Para cambios sencillos'
}

/** Lee la salida de `agy models` ("id<tab>Nombre (Esfuerzo)") y junta las variantes de cada modelo. */
export function parseGeminiModels(output: string): AiModel[] {
  const models = new Map<string, AiModel>()
  for (const line of output.split(/\r?\n/)) {
    const match = /^(gemini-[a-z0-9.-]+)-(low|medium|high|xhigh|max)\s+(.+?)(?:\s*\([^)]*\))?\s*$/.exec(line)
    if (!match) continue
    const [, id, effort, name] = match as unknown as [string, string, Effort, string]
    const family = Object.keys(GEMINI_NOTES).find((key) => id.includes(key))
    const model = models.get(id) ?? { id, name, efforts: [], note: family ? GEMINI_NOTES[family]! : 'Modelo de Gemini' }
    model.efforts = EFFORTS.filter((e) => e === effort || model.efforts.includes(e))
    if (family === GEMINI_PREFERRED) model.preferred = true
    models.set(id, model)
  }
  const rank = (m: AiModel) => {
    const at = Object.keys(GEMINI_NOTES).findIndex((key) => m.id.includes(key))
    return at < 0 ? Object.keys(GEMINI_NOTES).length : at
  }
  return [...models.values()].sort((a, b) => rank(a) - rank(b))
}
