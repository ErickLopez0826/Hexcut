/** Contrato entre el proceso principal y la interfaz. */
import type { SubtitleChoice, SubtitleQuality, SystemInfo } from './requirements.ts'
import type { Asset, FormatId } from '../core/model.ts'
import type { AiProvider, ModelCatalog, ModelChoice } from './models.ts'

export type { AiProvider, ModelCatalog, ModelChoice } from './models.ts'
import type { ExportFormat } from './exportFormats.ts'

export interface ChatEvent {
  type: 'text' | 'tool' | 'status' | 'error' | 'done'
  text: string
}

export interface SilenceOptions {
  /** Umbral en dB por debajo del cual se considera silencio. */
  thresholdDb?: number
  minDuration?: number
}

export interface TranscriptSegment {
  start: number
  end: number
  text: string
}

/** Resultado de dividir un audio: por las pistas del archivo o con la red neuronal. */
export interface SplitResult {
  method: 'tracks' | 'ai'
  parts: { path: string; label: 'Voces' | 'Juego' | 'Voz' | 'Fondo' }[]
}

/** Lo que se sabe de un enlace antes de descargarlo. */
export interface WebMediaInfo {
  url: string
  title: string
  /** Segundos; 0 si la página no lo dice. */
  duration: number
  uploader: string
  site: string
  /** Miniatura incrustada (data URL) o null. */
  thumbnail: string | null
  /** Alturas de video disponibles, de mayor a menor. Vacía si solo hay audio. */
  heights: number[]
}

/** maxHeight null = la mejor que haya. */
export type WebFormat = { kind: 'video'; maxHeight: number | null } | { kind: 'audio' }

export type CutoutQuality = 'fast' | 'best'

export interface CutoutStatus {
  /** La calidad adecuada para la memoria de este equipo. */
  recommended: CutoutQuality
  /** Lo que falta por descargar de cada modelo. */
  downloadBytes: Record<CutoutQuality, number>
}

export interface TranscriberStatus {
  ready: boolean
  /** La calidad que se usará (con "auto", la elegida para este equipo). */
  quality: SubtitleQuality
  gpu: boolean
  /** Lo que falta por descargar. */
  downloadBytes: number
}

export interface AgentResponse {
  text?: string
  /** Imágenes JPEG en base64. */
  images?: string[]
}

export interface ProjectSummary {
  id: string
  name: string
  format: FormatId
  /** Segundos. */
  duration: number
  updatedAt: number
  /** JPEG como data URL. */
  thumbnail: string | null
}

export interface AiAccount {
  provider: AiProvider
  /** El programa de esa IA está en el equipo. */
  installed: boolean
  /** Tiene una sesión iniciada; `null` si no se puede saber sin gastar una petición. */
  signedIn: boolean | null
  /** La persona ha elegido usarla en Hexcut. */
  connected: boolean
  /** Correo o plan de la sesión, para reconocerla. */
  account?: string
}

export interface HexcutBridge {
  /** Estado de cada IA en este equipo. */
  aiAccounts(): Promise<AiAccount[]>
  /** Abre una ventana de terminal visible para instalar el programa o iniciar sesión. */
  aiSetup(provider: AiProvider, step: 'install' | 'login'): Promise<void>
  /** Comprueba la sesión y la recuerda en Hexcut. */
  aiConnect(provider: AiProvider): Promise<AiAccount[]>
  /** Deja de usarla en Hexcut (no cierra la sesión del programa). */
  aiDisconnect(provider: AiProvider): Promise<AiAccount[]>

  toolsStatus(): Promise<{ ffmpeg: boolean }>
  /** Descarga FFmpeg; avisa del avance por `onTaskProgress`. */
  installFfmpeg(): Promise<void>

  projectsList(): Promise<ProjectSummary[]>
  projectsCreate(json: string): Promise<string>
  projectsLoad(id: string): Promise<{ json: string; chat: string | null }>
  projectsSave(id: string, json: string, thumbnail?: string | null): Promise<void>
  projectsSaveChat(id: string, json: string): Promise<void>
  projectsRename(id: string, name: string): Promise<void>
  projectsDuplicate(id: string): Promise<string>
  /** Envía el proyecto a la papelera de Windows. */
  projectsTrash(id: string): Promise<void>

  pickMedia(): Promise<string[]>
  pathForFile(file: File): string
  /** Analiza un archivo y autoriza su lectura desde la interfaz. */
  probe(path: string): Promise<Omit<Asset, 'id'>>
  /** Devuelve las rutas rechazadas (no existen o no son multimedia local). */
  allowPaths(paths: string[]): Promise<string[]>
  mediaUrl(path: string): string
  makeCompatible(path: string): Promise<string>
  detectSilences(path: string, options?: SilenceOptions): Promise<{ start: number; end: number }[]>

  detectScenes(path: string, threshold?: number): Promise<number[]>
  /** Amplitud 0..255, 50 valores por segundo del archivo. */
  audioPeaks(path: string): Promise<Uint8Array>
  systemInfo(): Promise<SystemInfo>
  /** Lo que falta por descargar para traducir de un idioma a otro. */
  translatorStatus(from: string, to: string): Promise<{ downloadBytes: number }>
  installTranslator(from: string, to: string): Promise<void>
  translate(texts: string[], from: string, to: string): Promise<string[]>
  transcriberStatus(quality?: SubtitleChoice): Promise<TranscriberStatus>
  installTranscriber(quality?: SubtitleChoice): Promise<void>
  transcribe(path: string, language?: string, includeGame?: boolean, quality?: SubtitleChoice): Promise<TranscriptSegment[]>

  /** Copia un efecto incluido a la carpeta del usuario, lo autoriza y devuelve su ruta. */
  soundPath(id: string): Promise<string>
  cutoutStatus(): Promise<CutoutStatus>
  /** Ruta de un PNG con el fondo de esa imagen transparente. */
  splitAudio(path: string): Promise<SplitResult>
  removeBackground(path: string, quality: CutoutQuality): Promise<string>
  webInfo(url: string): Promise<WebMediaInfo>
  /** Devuelve la ruta del archivo descargado. */
  webDownload(url: string, format: WebFormat): Promise<string>
  webCancel(): Promise<void>
  onWebProgress(listener: (fraction: number, step: string) => void): () => void
  onTaskProgress(listener: (fraction: number) => void): () => void

  saveDialog(defaultName: string, extension: 'hexcut' | ExportFormat): Promise<string | null>
  openProjectDialog(): Promise<string | null>
  writeProject(path: string, json: string): Promise<void>
  readProject(path: string): Promise<string>

  fileExists(path: string): Promise<boolean>
  fileOpen(path: string): Promise<number>
  fileWrite(handle: number, data: Uint8Array, position: number): Promise<void>
  /** En .mp3 y .gif lo escrito se convierte antes de guardar. */
  fileClose(handle: number, keep: boolean, audioKbps?: number): Promise<void>
  showInFolder(path: string): Promise<void>

  onAgentRequest(handler: (method: string, params: unknown, turn: string) => Promise<AgentResponse>): () => void

  /** `context` es la parte de la conversación que esa IA todavía no conoce. */
  chatSend(provider: AiProvider, message: string, context?: string, choice?: ModelChoice): Promise<void>
  /** Modelos disponibles en cada CLI instalado. */
  chatModels(): Promise<ModelCatalog>
  chatStop(): Promise<void>
  chatReset(): Promise<void>
  onChatEvent(listener: (event: ChatEvent) => void): () => void
}
