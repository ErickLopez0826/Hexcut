/**
 * Descarga de videos y audios desde un enlace. La descarga sigue aunque se cambie de pestaña
 * y no bloquea el editor.
 */
import { create } from 'zustand'
import type { WebFormat, WebMediaInfo } from '../shared/ipc.ts'
import { bridge, importAsset, projectGeneration, toast } from './app.ts'

export type WebStatus = 'idle' | 'searching' | 'ready' | 'downloading'

export interface WebState {
  url: string
  status: WebStatus
  info: WebMediaInfo | null
  /** 0 a 1 mientras descarga. */
  progress: number
  /** Qué se está haciendo ("Descargando", "Uniendo video y audio"…). */
  step: string
  error: string | null
}

const IDLE = { status: 'idle' as WebStatus, info: null, progress: 0, step: '', error: null }

export const useWeb = create<WebState>(() => ({ url: '', ...IDLE }))

/** Cada búsqueda o descarga anula lo que devuelvan las anteriores. */
let ticket = 0

const reason = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')

export const web = {
  setUrl(url: string) {
    if (useWeb.getState().status === 'downloading') return
    if (useWeb.getState().status === 'searching') void bridge.webCancel()
    ticket++
    useWeb.setState({ url, ...IDLE })
  },

  /** Consulta el enlace: título, duración, miniatura y calidades. */
  async search() {
    const { url, status } = useWeb.getState()
    if (!url.trim() || status === 'searching' || status === 'downloading') return
    const mine = ++ticket
    useWeb.setState({ ...IDLE, status: 'searching' })
    const off = bridge.onWebProgress((progress, step) => mine === ticket && useWeb.setState({ progress, step }))
    try {
      const info = await bridge.webInfo(url.trim())
      if (mine === ticket) useWeb.setState({ status: 'ready', info, progress: 0, step: '' })
    } catch (error) {
      if (mine === ticket) useWeb.setState({ ...IDLE, error: reason(error) })
    } finally {
      off()
    }
  },

  /** Descarga y deja el archivo en Medios. */
  async download(format: WebFormat) {
    const { info, status } = useWeb.getState()
    if (!info || status !== 'ready') return
    const mine = ++ticket
    const project = projectGeneration()
    useWeb.setState({ status: 'downloading', progress: 0, step: 'Preparando', error: null })
    const off = bridge.onWebProgress((progress, step) => mine === ticket && useWeb.setState({ progress, step }))
    try {
      const path = await bridge.webDownload(info.url, format)
      if (mine !== ticket) return
      if (project !== projectGeneration()) {
        toast(`Descargado en ${path}. No se añadió porque cambiaste de proyecto`)
      } else {
        await importAsset(path)
        toast(`"${info.title}" ya está en Medios`)
      }
      useWeb.setState({ url: '', ...IDLE })
    } catch (error) {
      if (mine === ticket) useWeb.setState({ status: 'ready', progress: 0, step: '', error: reason(error) })
    } finally {
      off()
    }
  },

  cancel() {
    ticket++
    void bridge.webCancel()
    useWeb.setState((s) => ({ status: s.info ? 'ready' : 'idle', progress: 0, step: '', error: null }))
  }
}
