/** Modelo y esfuerzo elegidos para cada IA; se recuerdan entre sesiones. */
import { create } from 'zustand'
import type { AiModel, AiProvider, ModelCatalog, ModelChoice } from '../shared/models.ts'
import { bridge } from './app.ts'

const KEY = 'hexcut:chat:models'

interface ModelState {
  /** null mientras se consulta a los CLI. */
  catalog: ModelCatalog | null
  choice: Partial<Record<AiProvider, ModelChoice>>
  load(): Promise<void>
  /** Vuelve a preguntar, p. ej. tras conectar una IA. */
  reload(): Promise<void>
  /** Cambia modelo y/o esfuerzo; el esfuerzo se ajusta a lo que admita el modelo. */
  select(provider: AiProvider, patch: Partial<ModelChoice>): void
}

function saved(): ModelState['choice'] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as ModelState['choice']
  } catch {
    return {}
  }
}

/** La elección guardada si sigue existiendo; si no, el recomendado para video. */
function valid(models: AiModel[], wanted?: Partial<ModelChoice>): ModelChoice | undefined {
  const model = models.find((m) => m.id === wanted?.model) ?? models.find((m) => m.preferred) ?? models[0]
  if (!model) return undefined
  const effort = wanted?.effort && model.efforts.includes(wanted.effort) ? wanted.effort : model.efforts.includes('medium') ? 'medium' : model.efforts[0]!
  return { model: model.id, effort }
}

let loading: Promise<void> | null = null

export const useModels = create<ModelState>((set, get) => ({
  catalog: null,
  choice: {},
  load() {
    loading ??= bridge
      .chatModels()
      .then((catalog) => {
        const stored = saved()
        set({ catalog, choice: { claude: valid(catalog.claude, stored.claude), gemini: valid(catalog.gemini, stored.gemini) } })
      })
      .catch(() => {
        loading = null
      })
    return loading
  },
  reload() {
    loading = null
    set({ catalog: null })
    return get().load()
  },
  select(provider, patch) {
    const { catalog, choice } = get()
    if (!catalog) return
    const next = { ...choice, [provider]: valid(catalog[provider], { ...choice[provider], ...patch }) }
    set({ choice: next })
    localStorage.setItem(KEY, JSON.stringify(next))
  }
}))
