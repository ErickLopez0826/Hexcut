/**
 * Controlador de la interfaz. Los componentes leen estado con `useProject`,
 * `usePlayer` y `useUi`, y actúan con `run` (un comando) o con `actions`.
 */
import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { findSound } from '../core/catalog/sounds.ts'
import { SUBTITLE_TRACK, type CommandName, type CommandResult } from '../core/commands.ts'
import { Editor, type ExecuteOptions } from '../core/editor.ts'
import { assertAiMayEdit } from '../core/guard.ts'
import { EPS, clipEnd, findClip, projectDuration, type Asset, type FormatId, type Project, type Transition } from '../core/model.ts'
import { EXPORT_FORMATS, type ExportFormat, type QualityId } from '../shared/exportFormats.ts'
import type { AiProvider, CutoutQuality, HexcutBridge, SplitResult } from '../shared/ipc.ts'
import type { SubtitleChoice } from '../shared/requirements.ts'
import { loadChat, useChat } from './chatStore.ts'
import { Compositor } from './engine/compositor.ts'
import { exportVideo } from './engine/export.ts'
import { MediaPool } from './engine/media.ts'
import { Player, type PlayerState } from './engine/player.ts'

declare global {
  interface Window {
    hexcut: HexcutBridge
  }
}

export const bridge = window.hexcut
export const editor = new Editor()
export const pool = new MediaPool((path) => bridge.mediaUrl(path))

export interface UiState {
  /** Menú de proyectos o editor. */
  screen: 'home' | 'editor'
  /** Proyecto de la biblioteca que se está editando. */
  projectId: string | null
  /** Clip cuya ventana de recorte está abierta. */
  cropClipId: string | null
  /** Ids de clips seleccionados. */
  selection: string[]
  /** Píxeles por segundo en la línea de tiempo. */
  zoom: number
  /** Imán al mover y recortar. */
  snapping: boolean
  leftTab: 'media' | 'text' | 'transitions' | 'filters' | 'effects' | 'sounds'
  /** Efecto de sonido que se está escuchando en la biblioteca. */
  previewingSound: string | null
  /** Idioma de los subtítulos automáticos: "auto" o un código como "es". */
  subtitleLanguage: string
  /** Subtitular también lo que dice el juego, en grabaciones con pistas aparte. */
  subtitleGame: boolean
  subtitleQuality: SubtitleChoice
  /** Ventana con lo que puede hacer este equipo. */
  systemOpen: boolean
  rightTab: 'props' | 'chat'
  /** Ids que la IA acaba de cambiar; se resaltan un momento. */
  highlighted: string[]
  provider: AiProvider
  exportOpen: boolean
  paletteOpen: boolean
  /** 0..1 mientras se exporta. */
  exporting: number | null
  /** Tarea larga en curso (importando, analizando…). */
  busy: string | null
  toast: { id: number; text: string; kind: 'info' | 'error' } | null
  projectPath: string | null
  dirty: boolean
}

export const useUi = create<UiState>(() => ({
  screen: 'home',
  projectId: null,
  cropClipId: null,
  selection: [],
  zoom: 60,
  snapping: true,
  leftTab: 'media',
  previewingSound: null,
  subtitleLanguage: localStorage.getItem('hexcut:subtitles:language') ?? 'auto',
  subtitleGame: localStorage.getItem('hexcut:subtitles:game') === '1',
  subtitleQuality: (localStorage.getItem('hexcut:subtitles:quality') as SubtitleChoice | null) ?? 'auto',
  systemOpen: false,
  rightTab: 'props',
  highlighted: [],
  provider: 'claude',
  exportOpen: false,
  paletteOpen: false,
  exporting: null,
  busy: null,
  toast: null,
  projectPath: null,
  dirty: false
}))

export const setUi = (patch: Partial<UiState>) => useUi.setState(patch)

let toastId = 0
let toastTimer = 0
export function toast(text: string, kind: 'info' | 'error' = 'info') {
  clearTimeout(toastTimer)
  setUi({ toast: { id: ++toastId, text, kind } })
  toastTimer = window.setTimeout(() => setUi({ toast: null }), kind === 'error' ? 6000 : 2600)
}

export const useProject = (): Project =>
  useSyncExternalStore(
    (listener) => editor.subscribe(listener),
    () => editor.project
  )

// ---------- motor ----------

let player: Player | null = null
let preview: Compositor | null = null
let enginePromise: Promise<Player> | null = null
const playerListeners = new Set<() => void>()
const stopped: PlayerState = { time: 0, playing: false }

export const previewCanvas = document.createElement('canvas')

export function engine(): Promise<Player> {
  enginePromise ??= Compositor.create(pool, previewCanvas).then((compositor) => {
    preview = compositor
    player = new Player(() => editor.project, preview, pool)
    player.subscribe(() => playerListeners.forEach((l) => l()))
    player.requestRender()
    return player
  })
  return enginePromise
}

export const previewBoxes = () => preview?.boxes ?? []

export const currentTime = () => player?.getState().time ?? 0
export const seek = (time: number) => player?.seek(time)
export const togglePlay = () => player?.toggle()

export const usePlayer = (): PlayerState =>
  useSyncExternalStore(
    (listener) => {
      playerListeners.add(listener)
      return () => void playerListeners.delete(listener)
    },
    () => player?.getState() ?? stopped
  )

// ---------- reacción a los cambios ----------

let highlightTimer = 0
/** Sube cada vez que se crea o abre un proyecto, para detectar cambios durante una espera. */
let generation = 0
/** Cambia cada vez que se abre o se crea otro proyecto. */
export const projectGeneration = () => generation
editor.subscribe(({ project, changed, source, label, replaced }) => {
  const exists = new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.id)))
  const { selection } = useUi.getState()
  setUi({ selection: selection.filter((id) => exists.has(id)), dirty: true })
  // Otro proyecto: no debe escribirse sobre el archivo ni la entrada del anterior.
  if (replaced) {
    generation++
    setUi({ projectPath: null, projectId: null, cropClipId: null })
  }
  if (source === 'ai') {
    clearTimeout(highlightTimer)
    setUi({ highlighted: changed })
    highlightTimer = window.setTimeout(() => setUi({ highlighted: [] }), 2200)
    toast(label)
  }
  player?.requestRender()
})

/** Ejecuta un comando y muestra el error si falla. */
export function run(name: CommandName, params: unknown = {}, options?: ExecuteOptions): CommandResult | null {
  try {
    return editor.execute(name, params, options)
  } catch (error) {
    toast((error as Error).message, 'error')
    return null
  }
}

async function busy<T>(label: string, task: () => Promise<T>): Promise<T> {
  setUi({ busy: label })
  try {
    return await task()
  } finally {
    setUi({ busy: null })
  }
}

// ---------- importación ----------

/** Analiza el archivo, crea una copia compatible si hace falta y lo añade a la biblioteca. */
export async function importAsset(path: string, extra: Partial<Pick<Asset, 'name' | 'cutoutOf' | 'stem' | 'ai'>> = {}): Promise<string> {
  const info = await bridge.probe(path)
  const existing = editor.project.assets.find((a) => a.path === info.path)
  if (existing) return existing.id
  const asset: Asset = { ...info, ...extra, id: '' }
  if (!(await pool.canDecode(asset))) asset.proxyPath = await bridge.makeCompatible(asset.path)
  if (asset.kind !== 'image' && !(asset.duration > 0)) throw new Error(`"${asset.name}" no tiene duración`)
  const { id: _, ...rest } = asset
  return editor.execute('asset.add', { asset: rest })['assetId'] as string
}

// ---------- acciones ----------

const selectedOrUnderCursor = () => {
  const { selection } = useUi.getState()
  const time = currentTime()
  return selection.filter((id) => {
    const found = findClip(editor.project, id)
    return found && time > found.clip.start + EPS && time < clipEnd(found.clip) - EPS
  })
}

/** Corta un clip en varios puntos como un solo paso de deshacer. */
export function splitAt(clipId: string, times: number[], source: 'user' | 'ai' = 'user', mergeKey = `split:${clipId}:${Date.now()}`) {
  let current = clipId
  for (const time of [...times].sort((a, b) => a - b)) {
    const result = editor.execute('clip.split', { time, clipIds: [current] }, { source, mergeKey, label: 'Separar escenas' })
    current = (result['newClipIds'] as string[])[0]!
  }
}

async function withProgress<T>(label: string, task: () => Promise<T>): Promise<T> {
  const off = bridge.onTaskProgress((p) => setUi({ busy: `${label} · ${Math.round(p * 100)} %` }))
  try {
    return await busy(`${label}…`, task)
  } finally {
    off()
  }
}

/** Carga un proyecto ya leído: autoriza sus archivos y recalcula las copias compatibles. */
async function loadProject(project: Project, path: string | null) {
  // La ruta de la copia compatible guardada en el archivo no se usa.
  for (const asset of project.assets ?? []) delete asset.proxyPath
  editor.execute('project.load', { project })
  // Desde aquí es otro proyecto: guardar en la entrada del anterior lo sobrescribiría.
  setUi({ projectId: null })
  let opened = generation
  await busy('Abriendo proyecto…', async () => {
    const rejected = await bridge.allowPaths(editor.project.assets.map((a) => a.path))
    if (rejected.length) toast(`No se encuentran ${rejected.length} archivos del proyecto`, 'error')
    const next = structuredClone(editor.project)
    let changed = false
    for (const asset of next.assets) {
      if (rejected.includes(asset.path) || (await pool.canDecode(asset))) continue
      asset.proxyPath = await bridge.makeCompatible(asset.path)
      changed = true
    }
    if (changed && opened === generation) {
      editor.execute('project.load', { project: next })
      opened = generation
    }
  })
  if (opened !== generation) return
  setUi({ projectPath: path, dirty: false, selection: [] })
  seek(0)
}

// ---------- guardado automático en la biblioteca ----------

let saveTimer = 0
/** Mientras se abre un proyecto no se guarda nada: aún no se sabe su id. */
let loading = 0
let unsaved = false
let saving: Promise<void> = Promise.resolve()

function thumbnail(): string | null {
  if (useUi.getState().screen !== 'editor' || !previewCanvas.width) return null
  // Si bajo el cabezal no hay imagen, se conserva la miniatura anterior en vez de guardar un cuadro negro.
  const time = currentTime()
  const visible = editor.project.tracks.some(
    (t) => t.kind !== 'audio' && !t.hidden && t.clips.some((c) => time >= c.start && time < c.start + c.duration)
  )
  if (!visible) return null
  const small = document.createElement('canvas')
  small.width = 320
  small.height = Math.max(1, Math.round((320 * previewCanvas.height) / previewCanvas.width))
  small.getContext('2d')!.drawImage(previewCanvas, 0, 0, small.width, small.height)
  return small.toDataURL('image/jpeg', 0.7)
}

async function persist() {
  if (!unsaved || loading) return
  unsaved = false
  const project = editor.project
  const current = generation
  const { projectId } = useUi.getState()
  const json = JSON.stringify(project, null, 2)
  if (projectId) return bridge.projectsSave(projectId, json, thumbnail())
  // Un proyecto vacío sin entrada propia no merece una.
  if (!project.assets.length && !project.tracks.some((t) => t.clips.length)) return
  const id = await bridge.projectsCreate(json)
  if (current === generation) setUi({ projectId: id })
}

/** Guarda ya lo pendiente; las escrituras van una detrás de otra. */
export function flush(): Promise<void> {
  clearTimeout(saveTimer)
  saving = saving.then(persist).catch((error) => toast(`No se pudo guardar: ${(error as Error).message}`, 'error'))
  return saving
}

export async function saveChat() {
  await flush()
  const { projectId } = useUi.getState()
  if (projectId) await bridge.projectsSaveChat(projectId, JSON.stringify(useChat.getState().messages))
}

editor.subscribe(() => {
  unsaved = true
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void flush(), 500)
})
window.addEventListener('beforeunload', () => void flush())

/** Detiene a la IA y cambia la conversación por la del proyecto que se abre. */
function switchChat(json: string | null) {
  void bridge.chatReset()
  loadChat(json)
}

/** Cambia de proyecto sin mezclar el guardado del anterior. Devuelve el fallo, si lo hubo. */
async function switchProject(task: () => Promise<void>): Promise<Error | null> {
  await flush()
  player?.pause()
  loading++
  try {
    await task()
    setUi({ screen: 'editor', selection: [] })
    return null
  } catch (error) {
    toast((error as Error).message, 'error')
    return error as Error
  } finally {
    loading--
    unsaved = false
  }
}

// ---------- efectos de sonido ----------

let soundPreview: HTMLAudioElement | null = null

function stopSound() {
  soundPreview?.pause()
  soundPreview = null
  setUi({ previewingSound: null })
}

/** Clips copiados, por id: se pegan duplicándolos donde esté el cabezal. */
let clipboard: string[] = []

const existing = (ids: string[]) => ids.map((id) => findClip(editor.project, id)?.clip).filter((c) => c !== undefined)

/** El clip que manda cuando hay varios seleccionados: el primero que se vea, no uno de audio. */
export function primaryClip(project: Project, selection: string[]) {
  const clips = selection.map((id) => findClip(project, id)?.clip).filter((c) => c !== undefined)
  return clips.find((c) => c.kind !== 'audio') ?? clips[0]
}

/** Duplica varios clips de una vez, conservando sus distancias, con el primero en `start`. */
function copyClips(ids: string[], start?: number) {
  const clips = existing(ids)
  if (!clips.length) return
  const first = Math.min(...clips.map((c) => c.start))
  const last = Math.max(...clips.map((c) => c.start + c.duration))
  const at = start ?? last
  try {
    const results = editor.batch(
      clips.map((c) => ({ name: 'clip.duplicate', params: { clipId: c.id, start: at + (c.start - first) } })),
      { label: clips.length > 1 ? 'Duplicar clips' : 'Duplicar' }
    )
    actions.select(results.map((r) => r['clipId'] as string))
  } catch (error) {
    toast((error as Error).message, 'error')
  }
}

export const actions = {
  copy() {
    const { selection } = useUi.getState()
    if (!selection.length) return
    clipboard = [...selection]
    toast(selection.length > 1 ? `${selection.length} clips copiados` : 'Clip copiado')
  },

  canPaste: () => existing(clipboard).length > 0,

  paste() {
    if (!actions.canPaste()) return toast('Copia primero un clip (Ctrl+C)')
    copyClips(clipboard, currentTime())
  },

  select(ids: string[], additive = false) {
    const { selection } = useUi.getState()
    if (!additive) return setUi({ selection: ids })
    const next = new Set(selection)
    for (const id of ids) if (!next.delete(id)) next.add(id)
    setUi({ selection: [...next] })
  },

  setSubtitleQuality(quality: SubtitleChoice) {
    localStorage.setItem('hexcut:subtitles:quality', quality)
    setUi({ subtitleQuality: quality })
  },
  setSubtitleGame(include: boolean) {
    localStorage.setItem('hexcut:subtitles:game', include ? '1' : '0')
    setUi({ subtitleGame: include })
  },

  /** Reparte voces y resto del audio de un clip en pistas propias. Si algo falla, lanza el error. */
  async splitClipAudio(clipId: string, options: ExecuteOptions = {}): Promise<SplitResult['method']> {
    const started = generation
    const clip = findClip(editor.project, clipId)?.clip
    const asset = editor.project.assets.find((a) => a.id === clip?.assetId)
    if (!clip || !asset?.hasAudio) throw new Error('Ese clip no tiene audio')
    const result = await withProgress(`Separando el audio de ${asset.name}`, () => bridge.splitAudio(asset.path))
    if (started !== generation) throw new Error('Se cambió de proyecto mientras se separaba el audio')
    if (!findClip(editor.project, clipId)) throw new Error('El clip ya no está en la línea de tiempo')
    const base = asset.name.replace(/\.[^.]+$/, '')
    const parts: { assetId: string; trackName: string }[] = []
    for (const part of result.parts) {
      const stem = part.label === 'Voces' || part.label === 'Voz' ? 'voice' : 'other'
      const assetId = await importAsset(part.path, { name: `${base} (${part.label.toLowerCase()}).flac`, stem, ...(options.source === 'ai' && { ai: true }) })
      parts.push({ assetId, trackName: part.label })
    }
    editor.execute('clip.splitAudio', { clipId, parts }, options)
    return result.method
  },

  async separateAudio(clipId = useUi.getState().selection[0]) {
    if (!clipId) return toast('Selecciona un clip con audio')
    if (useUi.getState().busy) return toast('Espera a que termine la tarea actual')
    try {
      const method = await actions.splitClipAudio(clipId)
      toast(method === 'tracks' ? 'Voces y juego, cada uno en su pista' : 'Voz y fondo, cada uno en su pista')
    } catch (error) {
      toast((error as Error).message, 'error')
    }
  },

  setSubtitleLanguage(language: string) {
    localStorage.setItem('hexcut:subtitles:language', language)
    setUi({ subtitleLanguage: language })
  },

  /**
   * Cambia las imágenes de esos clips por copias con el fondo transparente, en un solo
   * paso de deshacer. Devuelve cuántos clips cambió; si algo falla, lanza el error.
   */
  async cutout(clipIds: string[], quality: CutoutQuality, options: ExecuteOptions = {}): Promise<number> {
    const started = generation
    const byAsset = new Map<Asset, string[]>()
    for (const id of clipIds) {
      const clip = findClip(editor.project, id)?.clip
      const asset = editor.project.assets.find((a) => a.id === clip?.assetId)
      if (clip?.kind !== 'image' || !asset) throw new Error('El fondo solo se puede quitar de imágenes')
      // Repetir parte siempre de la imagen original, no de un recorte anterior.
      const source = editor.project.assets.find((a) => a.id === asset.cutoutOf) ?? asset
      byAsset.set(source, [...(byAsset.get(source) ?? []), id])
    }
    const mergeKey = options.mergeKey ?? `cutout:${Date.now()}`
    let done = 0
    for (const [asset, ids] of byAsset) {
      const path = await withProgress(`Quitando el fondo de ${asset.name}`, () => bridge.removeBackground(asset.path, quality))
      if (started !== generation) throw new Error('Se cambió de proyecto mientras se quitaba el fondo')
      const name = `${asset.name.replace(/\.[^.]+$/, '')} (sin fondo).png`
      const assetId = await importAsset(path, { name, cutoutOf: asset.id, ...(options.source === 'ai' && { ai: true }) })
      const present = ids.filter((id) => findClip(editor.project, id))
      if (present.length) editor.execute('clip.update', { clipIds: present, assetId }, { ...options, mergeKey, label: 'Quitar fondo' })
      done += present.length
    }
    return done
  },

  async removeBackground(clipIds: string[], quality: CutoutQuality) {
    if (useUi.getState().busy) return toast('Espera a que termine la tarea actual')
    try {
      if (await actions.cutout(clipIds, quality)) toast('Fondo quitado')
    } catch (error) {
      toast((error as Error).message, 'error')
    }
  },

  restoreBackground(clipIds: string[]) {
    const originals = clipIds.map((id) => {
      const clip = findClip(editor.project, id)?.clip
      const original = editor.project.assets.find((a) => a.id === clip?.assetId)?.cutoutOf
      return { id, original }
    })
    const found = originals.filter((o) => editor.project.assets.some((a) => a.id === o.original))
    if (!found.length) return toast('La imagen original ya no está en la biblioteca', 'error')
    try {
      editor.batch(
        found.map((o) => ({ name: 'clip.update', params: { clipIds: [o.id], assetId: o.original } })),
        { label: 'Recuperar fondo' }
      )
    } catch (error) {
      toast((error as Error).message, 'error')
    }
  },

  /** Escucha un efecto; si ya suena ese mismo, lo detiene. */
  async previewSound(id: string) {
    const same = useUi.getState().previewingSound === id
    stopSound()
    if (same) return
    setUi({ previewingSound: id })
    try {
      const path = await bridge.soundPath(id)
      // Mientras se preparaba pudo pedirse otro o detenerse.
      if (useUi.getState().previewingSound !== id) return
      const audio = new Audio(bridge.mediaUrl(path))
      soundPreview = audio
      audio.addEventListener('ended', () => soundPreview === audio && stopSound())
      await audio.play()
    } catch (error) {
      if (useUi.getState().previewingSound !== id) return
      stopSound()
      toast((error as Error).message, 'error')
    }
  },

  /** Pone un efecto en una pista de audio libre, en el cabezal o donde se indique. */
  async addSound(id: string, options: { start?: number; trackId?: string } = {}) {
    try {
      const assetId = await importAsset(await bridge.soundPath(id), { name: findSound(id)!.name })
      return actions.addToTimeline(assetId, { start: options.start ?? currentTime(), trackId: options.trackId })
    } catch (error) {
      toast((error as Error).message, 'error')
      return null
    }
  },

  async importFiles(paths?: string[]) {
    const list = paths ?? (await bridge.pickMedia())
    if (!list.length) return []
    const ids: string[] = []
    await busy(list.length > 1 ? `Importando ${list.length} archivos…` : 'Importando…', async () => {
      for (const path of list) {
        try {
          ids.push(await importAsset(path))
        } catch (error) {
          toast((error as Error).message, 'error')
        }
      }
    })
    return ids
  },

  addToTimeline(assetId: string, options: { start?: number; trackId?: string } = {}) {
    const result = run('clip.add', { assetId, ...options })
    if (result) actions.select([result['clipId'] as string])
    return result
  },

  addText(content = 'Tu texto', style: Record<string, unknown> = {}, y?: number) {
    const result = run('clip.addText', { content, start: currentTime(), duration: 3, style, y })
    if (result) actions.select([result['clipId'] as string])
    return result
  },

  split() {
    const ids = selectedOrUnderCursor()
    run('clip.split', { time: currentTime(), ...(ids.length ? { clipIds: ids } : {}) })
  },

  remove(ripple = false) {
    const { selection } = useUi.getState()
    if (selection.length) run('clip.delete', { clipIds: selection, ripple })
  },

  duplicate() {
    copyClips(useUi.getState().selection)
  },

  detachAudio(clipId = useUi.getState().selection[0]) {
    if (clipId) run('clip.detachAudio', { clipId })
  },

  applyTransition(type: Transition['type'], duration = 0.6) {
    const { selection } = useUi.getState()
    if (!selection.length) return toast('Selecciona un clip para ponerle la transición')
    run('clip.update', { clipIds: selection, transition: { type, duration } })
  },

  /** Pone la transición al inicio de ese clip, es decir, en la unión con el anterior. */
  dropTransition(clipId: string, type: Transition['type']) {
    const found = findClip(editor.project, clipId)
    if (!found) return
    const { track, clip } = found
    const previous = track.clips[track.clips.indexOf(clip) - 1]
    const joined = previous && Math.abs(clipEnd(previous) - clip.start) < 1.5 / editor.project.settings.fps
    // Como mucho, la mitad del clip más corto de la unión.
    const room = Math.min(clip.duration, joined ? previous.duration : clip.duration) / 2
    const duration = Math.max(0.05, Math.min(clip.transition?.duration ?? 0.6, room))
    if (run('clip.update', { clipIds: [clipId], transition: { type, duration } })) actions.select([clipId])
  },

  applyFilter(filter: string) {
    const { selection } = useUi.getState()
    if (!selection.length) return toast('Selecciona un clip para aplicar el filtro')
    run('clip.update', { clipIds: selection, filter })
  },

  async removeSilences(clipId: string, options: { thresholdDb?: number; minDuration?: number; padding?: number; previewOnly?: boolean } = {}) {
    const found = findClip(editor.project, clipId)
    const asset = editor.project.assets.find((a) => a.id === found?.clip.assetId)
    if (!found || !asset?.hasAudio) throw new Error('El clip no tiene audio')
    const { clip } = found
    const silences = await busy('Buscando silencios…', () => bridge.detectSilences(asset.proxyPath ?? asset.path, options))
    const padding = options.padding ?? 0.1
    // De tiempo del archivo a tiempo de la línea, limitado a lo que ocupa el clip.
    const toTimeline = (s: number) => clip.start + (s - clip.sourceIn) / clip.speed
    const ranges = silences
      .map((r) => ({
        start: Math.max(clip.start, toTimeline(r.start + padding)),
        end: Math.min(clipEnd(clip), toTimeline(r.end - padding))
      }))
      .filter((r) => r.end - r.start > 0.1)
    return { ranges }
  },

  async cutSilences() {
    const [id] = useUi.getState().selection
    if (!id) return toast('Selecciona un clip con audio')
    try {
      const { ranges } = await actions.removeSilences(id)
      if (!ranges.length) return toast('No se encontraron silencios')
      run('timeline.removeRanges', { ranges, ripple: true })
      toast(`${ranges.length} silencios quitados`)
    } catch (error) {
      toast((error as Error).message, 'error')
    }
  },

  /** Transcribe los clips con audio (o solo el indicado). Tiempos de la línea de tiempo. */
  async transcribeTimeline(options: { clipId?: string; language?: string; includeGame?: boolean } = {}) {
    const project = editor.project
    const clips = project.tracks
      .flatMap((t) => (t.muted ? [] : t.clips))
      .filter((c) => (options.clipId ? c.id === options.clipId : !c.muted))
      .filter((c) => (c.kind === 'video' || c.kind === 'audio') && project.assets.find((a) => a.id === c.assetId)?.hasAudio)
      // La música y el ruido separados no tienen nada que subtitular.
      .filter((c) => options.clipId !== undefined || project.assets.find((a) => a.id === c.assetId)?.stem !== 'other')
    if (!clips.length) throw new Error('No hay ningún clip con voz que transcribir')

    const quality = useUi.getState().subtitleQuality
    const state = await bridge.transcriberStatus(quality)
    if (!state.ready) {
      const size = `${Math.round(state.downloadBytes / 1e6)} MB`
      await withProgress(`Descargando el motor de subtítulos (${size}, solo la primera vez)`, () => bridge.installTranscriber(quality))
    }

    const language = options.language ?? useUi.getState().subtitleLanguage
    const segments: { start: number; end: number; text: string }[] = []
    for (const clip of clips.sort((a, b) => a.start - b.start)) {
      const asset = project.assets.find((a) => a.id === clip.assetId)!
      const found = await withProgress(`Escuchando ${asset.name}`, () =>
        bridge.transcribe(asset.path, language, options.includeGame ?? useUi.getState().subtitleGame, quality)
      )
      const toTimeline = (s: number) => clip.start + (s - clip.sourceIn) / clip.speed
      for (const s of found) {
        const start = Math.max(clip.start, toTimeline(s.start))
        const end = Math.min(clipEnd(clip), toTimeline(s.end))
        if (end - start > 0.1) segments.push({ start, end, text: s.text })
      }
    }
    return segments.sort((a, b) => a.start - b.start)
  },

  /** Traduce los subtítulos que hay en su pista. Un solo paso de deshacer. */
  async translateSubtitles(from: string, to: string, options: ExecuteOptions = {}): Promise<number> {
    const subtitles = () =>
      editor.project.tracks
        .filter((t) => t.kind === 'visual' && t.name === SUBTITLE_TRACK)
        .flatMap((t) => (t.locked ? [] : t.clips.filter((c) => c.kind === 'text' && c.text)))
    const clips = subtitles()
    if (!clips.length) throw new Error('No hay subtítulos que traducir: créalos primero (en una pista sin bloquear)')
    if (options.source === 'ai') assertAiMayEdit(editor.project, clips.map((c) => c.id))
    const project = generation

    const { downloadBytes } = await bridge.translatorStatus(from, to)
    if (downloadBytes) {
      const size = `${Math.round(downloadBytes / 1e6)} MB`
      await withProgress(`Descargando el traductor (${size}, solo la primera vez)`, () => bridge.installTranslator(from, to))
    }
    const translated = await withProgress('Traduciendo subtítulos', () => bridge.translate(clips.map((c) => c.text!.content), from, to))
    if (project !== generation) throw new Error('El proyecto cambió mientras se traducía; vuelve a intentarlo')

    // Lo que se haya borrado o reescrito mientras tanto se deja como está.
    const now = new Map(subtitles().map((c) => [c.id, c.text!.content]))
    const changes = clips.flatMap((c, i) => {
      const content = translated[i]?.trim()
      if (!content || now.get(c.id) !== c.text!.content) return []
      return [{ name: 'clip.update', params: { clipIds: [c.id], name: content.slice(0, 40), text: { content } } }]
    })
    if (changes.length) editor.batch(changes, { label: 'Traducir subtítulos', ...options })
    return changes.length
  },

  async autoTranslate(from: string, to: string) {
    if (useUi.getState().busy) return toast('Espera a que termine la tarea actual')
    try {
      const count = await actions.translateSubtitles(from, to)
      toast(`${count} subtítulos traducidos`)
    } catch (error) {
      toast((error as Error).message, 'error')
    }
  },

  async autoSubtitles() {
    if (useUi.getState().busy) return toast('Espera a que termine la tarea actual')
    try {
      const segments = await actions.transcribeTimeline()
      if (!segments.length) return toast('No se detectó voz')
      if (run('subtitles.add', { segments })) toast(`${segments.length} subtítulos añadidos`)
    } catch (error) {
      toast((error as Error).message, 'error')
    }
  },

  /** Instantes de la línea de tiempo donde cambia la escena dentro de un clip. */
  async detectScenes(clipId: string, threshold?: number) {
    const found = findClip(editor.project, clipId)
    const asset = editor.project.assets.find((a) => a.id === found?.clip.assetId)
    if (!found || asset?.kind !== 'video') throw new Error('Elige un clip de video')
    const { clip } = found
    const cuts = await busy('Buscando cambios de escena…', () => bridge.detectScenes(asset.proxyPath ?? asset.path, threshold))
    return cuts
      .map((s) => clip.start + (s - clip.sourceIn) / clip.speed)
      .filter((t) => t > clip.start + 0.2 && t < clipEnd(clip) - 0.2)
  },

  async splitScenes() {
    const [id] = useUi.getState().selection
    if (!id) return toast('Selecciona un clip de video')
    try {
      const times = await actions.detectScenes(id)
      if (!times.length) return toast('No se encontraron cambios de escena')
      splitAt(id, times)
      toast(`${times.length + 1} escenas separadas`)
    } catch (error) {
      toast((error as Error).message, 'error')
    }
  },

  setAiProtection(target: { trackId?: string; clipIds?: string[] }, locked: boolean) {
    run('protect.set', { ...target, protected: locked })
  },

  undo: () => void editor.undo(),
  redo: () => void editor.redo(),

  /** Siempre en una entrada nueva de la biblioteca: el proyecto que estaba abierto no se toca. */
  async newProject(format: FormatId = 'youtube', name?: string, by: 'user' | 'ai' = 'user') {
    const failed = await switchProject(async () => {
      editor.execute('project.new', { format, ...(name && { name }) })
      const id = await bridge.projectsCreate(JSON.stringify(editor.project, null, 2))
      // La IA está a mitad de su turno: reiniciar el chat la detendría.
      if (by === 'user') switchChat(null)
      setUi({ projectId: id, projectPath: null, dirty: false })
      seek(0)
    })
    if (failed && by === 'ai') throw failed
  },

  async openProject(id: string) {
    if (id === useUi.getState().projectId) return setUi({ screen: 'editor' })
    await switchProject(async () => {
      const { json, chat } = await bridge.projectsLoad(id)
      await loadProject(JSON.parse(json) as Project, null)
      switchChat(chat)
      setUi({ projectId: id })
    })
  },

  async goHome() {
    player?.pause()
    await flush()
    setUi({ screen: 'home', paletteOpen: false, exportOpen: false, systemOpen: false, cropClipId: null })
  },

  async renameProject(id: string, name: string) {
    if (!name.trim()) return
    if (id === useUi.getState().projectId) {
      run('project.settings', { name: name.trim() })
      await flush()
    } else await bridge.projectsRename(id, name.trim())
  },

  duplicateProject: (id: string) => bridge.projectsDuplicate(id),

  async deleteProject(id: string) {
    await flush()
    if (id === useUi.getState().projectId) {
      loading++
      editor.execute('project.new', {})
      switchChat(null)
      loading--
      unsaved = false
    }
    await bridge.projectsTrash(id)
  },

  async save(as?: string) {
    const started = generation
    const current = useUi.getState().projectPath
    const path = as ?? current ?? (await bridge.saveDialog(editor.project.name, 'hexcut'))
    if (!path) return null
    if (started !== generation) throw new Error('El proyecto cambió mientras se guardaba; vuelve a intentarlo')
    await bridge.writeProject(path, JSON.stringify(editor.project, null, 2))
    if (started === generation) setUi({ projectPath: path, dirty: false })
    toast('Proyecto guardado')
    return path
  },

  importProject: () => actions.open(),

  /** Abre un archivo .hexcut y lo añade a la biblioteca, sin tocar el proyecto que estaba abierto. */
  async open(from?: string, by: 'user' | 'ai' = 'user') {
    const path = from ?? (await bridge.openProjectDialog())
    if (!path) return
    const failed = await switchProject(async () => {
      await loadProject(JSON.parse(await bridge.readProject(path)) as Project, path)
      const id = await bridge.projectsCreate(JSON.stringify(editor.project, null, 2))
      if (by === 'user') switchChat(null)
      setUi({ projectId: id })
    })
    if (failed && by === 'ai') throw failed
  },

  async export(
    options: { path?: string; format?: ExportFormat; resolution?: number; fps?: number; quality?: QualityId; audioKbps?: number; signal?: AbortSignal } = {}
  ) {
    if (useUi.getState().exporting !== null) throw new Error('Ya hay una exportación en curso')
    if (projectDuration(editor.project) <= 0) throw new Error('La línea de tiempo está vacía')
    const wanted = options.format ?? 'mp4'
    const path = options.path ?? (await bridge.saveDialog(editor.project.name, wanted))
    if (!path) return null
    // El formato del archivo manda: es lo que la persona (o la IA) ha puesto en el nombre.
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    const format = extension in EXPORT_FORMATS ? (extension as ExportFormat) : wanted
    player?.pause()
    setUi({ exporting: 0 })
    let handle: number | null = null
    let ok = false
    try {
      handle = await bridge.fileOpen(path)
      const info = await exportVideo(
        structuredClone(editor.project),
        pool,
        { write: (data, position) => bridge.fileWrite(handle!, data, position) },
        { ...options, format, onProgress: (p) => setUi({ exporting: p }) }
      )
      ok = true
      return { path, ...info }
    } finally {
      if (handle !== null) await bridge.fileClose(handle, ok, options.audioKbps)
      setUi({ exporting: null })
    }
  }
}
