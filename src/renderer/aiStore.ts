/** Cuentas de IA de este equipo, para la pantalla de conexión y el chat. */
import { create } from 'zustand'
import type { AiAccount, AiProvider } from '../shared/ipc.ts'
import { bridge } from './app.ts'
import { useModels } from './modelStore.ts'

interface AiState {
  /** `null` mientras se comprueba por primera vez. */
  accounts: AiAccount[] | null
  /** IA con una operación en marcha. */
  working: AiProvider | null
  error: string | null
}

export const useAi = create<AiState>(() => ({ accounts: null, working: null, error: null }))

async function change(provider: AiProvider, task: () => Promise<AiAccount[]>) {
  useAi.setState({ working: provider, error: null })
  try {
    useAi.setState({ accounts: await task() })
  } catch (error) {
    // El puente antepone el nombre del canal al mensaje.
    useAi.setState({ error: (error as Error).message.replace(/^.*?Error: /, '') })
  } finally {
    useAi.setState({ working: null })
  }
}

export const ai = {
  /** Vuelve a mirar el equipo (tras instalar o iniciar sesión en la terminal). */
  async refresh() {
    useAi.setState({ error: null })
    useAi.setState({ accounts: await bridge.aiAccounts() })
  },
  setup(provider: AiProvider, step: 'install' | 'login') {
    useAi.setState({ error: null })
    void bridge.aiSetup(provider, step).catch((error: Error) => useAi.setState({ error: error.message }))
  },
  async connect(provider: AiProvider) {
    await change(provider, () => bridge.aiConnect(provider))
    void useModels.getState().reload()
  },
  disconnect: (provider: AiProvider) => change(provider, () => bridge.aiDisconnect(provider))
}
