import { CircleAlert, CircleCheck, FileOutput, Film, FolderOpen, Info, Music, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { projectDuration, type Project } from '../../core/model.ts'
import {
  AUDIO_KBPS,
  EXPORT_FORMATS,
  GIF_FPS,
  GIF_RESOLUTIONS,
  QUALITIES,
  VIDEO_FPS,
  VIDEO_RESOLUTIONS,
  estimateBytes,
  outputSize,
  type ExportFormat,
  type QualityId
} from '../../shared/exportFormats.ts'
import { actions, bridge, setUi, useProject, useUi } from '../app.ts'
import { Select, type SelectOption } from './controls/Select.tsx'
import './dialogs.css'

type ExportKind = (typeof EXPORT_FORMATS)[ExportFormat]['kind']
type VideoResolution = (typeof VIDEO_RESOLUTIONS)[number]
type GifResolution = (typeof GIF_RESOLUTIONS)[number]
type GifFps = (typeof GIF_FPS)[number]
type AudioKbps = (typeof AUDIO_KBPS)[number]

const STORAGE_KEY = 'hexcut:export'

const ALL_FORMATS = Object.keys(EXPORT_FORMATS) as ExportFormat[]
const VIDEO_FORMATS = ALL_FORMATS.filter((id) => EXPORT_FORMATS[id].kind === 'video')
const AUDIO_FORMATS = ALL_FORMATS.filter((id) => EXPORT_FORMATS[id].kind === 'audio')
const QUALITY_IDS = Object.keys(QUALITIES) as QualityId[]

interface ExportPrefs {
  format: ExportFormat
  videoFormat: ExportFormat
  audioFormat: ExportFormat
  videoResolution: VideoResolution
  gifResolution: GifResolution
  videoFps: number | null
  gifFps: GifFps
  quality: QualityId
  audioKbps: AudioKbps
}

interface ExportResult {
  path: string
  format: ExportFormat
  width: number
  height: number
  fps: number
  duration: number
}

const DEFAULT_PREFS: ExportPrefs = {
  format: 'mp4',
  videoFormat: 'mp4',
  audioFormat: 'mp3',
  videoResolution: 1080,
  gifResolution: 480,
  videoFps: null,
  gifFps: 15,
  quality: 'alta',
  audioKbps: 192
}

function isExportFormat(value: unknown): value is ExportFormat {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(EXPORT_FORMATS, value)
}

function isQualityId(value: unknown): value is QualityId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(QUALITIES, value)
}

function isOneOf<T extends number>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'number' && (list as readonly number[]).includes(value)
}

function loadPrefs(): ExportPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PREFS
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return DEFAULT_PREFS
    const data = parsed as Record<string, unknown>

    const format = isExportFormat(data['format']) ? data['format'] : DEFAULT_PREFS.format
    const rawVideoFormat = data['videoFormat']
    const videoFormat =
      isExportFormat(rawVideoFormat) && EXPORT_FORMATS[rawVideoFormat].kind === 'video'
        ? rawVideoFormat
        : EXPORT_FORMATS[format].kind === 'video'
          ? format
          : DEFAULT_PREFS.videoFormat
    const rawAudioFormat = data['audioFormat']
    const audioFormat =
      isExportFormat(rawAudioFormat) && EXPORT_FORMATS[rawAudioFormat].kind === 'audio'
        ? rawAudioFormat
        : EXPORT_FORMATS[format].kind === 'audio'
          ? format
          : DEFAULT_PREFS.audioFormat

    const videoResolution = isOneOf(VIDEO_RESOLUTIONS, data['videoResolution'])
      ? data['videoResolution']
      : DEFAULT_PREFS.videoResolution
    const gifResolution = isOneOf(GIF_RESOLUTIONS, data['gifResolution'])
      ? data['gifResolution']
      : DEFAULT_PREFS.gifResolution
    const rawFps = data['videoFps']
    const videoFps =
      typeof rawFps === 'number' && Number.isInteger(rawFps) && rawFps >= 1 && rawFps <= 120 ? rawFps : null
    const gifFps = isOneOf(GIF_FPS, data['gifFps']) ? data['gifFps'] : DEFAULT_PREFS.gifFps
    const quality = isQualityId(data['quality']) ? data['quality'] : DEFAULT_PREFS.quality
    const audioKbps = isOneOf(AUDIO_KBPS, data['audioKbps']) ? data['audioKbps'] : DEFAULT_PREFS.audioKbps

    return {
      format,
      videoFormat,
      audioFormat,
      videoResolution,
      gifResolution,
      videoFps,
      gifFps,
      quality,
      audioKbps
    }
  } catch {
    return DEFAULT_PREFS
  }
}

function savePrefs(prefs: ExportPrefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota or privacy restrictions.
  }
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function formatSize(bytes: number | null, duration: number): string {
  if (bytes === null) return 'Depende del contenido'
  if (duration <= 0 || bytes <= 0) return '0.0 MB'
  const gb = 1024 * 1024 * 1024
  const mb = 1024 * 1024
  if (bytes >= gb) return `~${(bytes / gb).toFixed(2)} GB`
  if (bytes >= mb * 0.1) return `~${(bytes / mb).toFixed(1)} MB`
  return `~${Math.max(1, Math.round(bytes / 1024))} KB`
}

function fileName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts.at(-1) || path
}

/** Highest rounded fps among video assets referenced by clips on the timeline. */
function maxTimelineVideoFps(project: Project): number | null {
  const referencedIds = new Set<string>()
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (clip.kind === 'video' && clip.assetId) referencedIds.add(clip.assetId)
    }
  }
  let maxFps = 0
  for (const asset of project.assets) {
    if (asset.kind === 'video' && referencedIds.has(asset.id) && asset.fps > maxFps) {
      maxFps = asset.fps
    }
  }
  return maxFps > 0 ? Math.round(maxFps) : null
}

function moveSegmentedIndex(key: string, current: number, length: number): number | null {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1) % length
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + length) % length
  if (key === 'Home') return 0
  if (key === 'End') return length - 1
  return null
}

export function ExportDialog() {
  const open = useUi((s) => s.exportOpen)
  const exporting = useUi((s) => s.exporting)
  const project = useProject()

  const [prefs, setPrefs] = useState<ExportPrefs>(loadPrefs)
  const [result, setResult] = useState<ExportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const isExporting = exporting !== null
  const { settings } = project

  const videoFpsList = useMemo(() => {
    const list = new Set<number>(VIDEO_FPS)
    list.add(settings.fps)
    return [...list].sort((a, b) => a - b)
  }, [settings.fps])

  const sourceVideoFps = useMemo(() => maxTimelineVideoFps(project), [project])

  const videoResolutionOptions = useMemo<SelectOption[]>(
    () =>
      VIDEO_RESOLUTIONS.map((res) => {
        const size = outputSize(settings, res)
        return {
          value: String(res),
          label: res === 2160 ? '4K' : `${res}p`,
          hint: `${size.width} × ${size.height}`
        }
      }),
    [settings]
  )

  const gifResolutionOptions = useMemo<SelectOption[]>(
    () =>
      GIF_RESOLUTIONS.map((res) => {
        const size = outputSize(settings, res)
        return {
          value: String(res),
          label: `${res}p`,
          hint: `${size.width} × ${size.height}`
        }
      }),
    [settings]
  )

  const videoFpsOptions = useMemo<SelectOption[]>(
    () =>
      videoFpsList.map((fps) => ({
        value: String(fps),
        label: `${fps} fps`,
        ...(fps === settings.fps && { hint: 'Proyecto' })
      })),
    [videoFpsList, settings.fps]
  )

  const gifFpsOptions = useMemo<SelectOption[]>(
    () =>
      GIF_FPS.map((fps) => ({
        value: String(fps),
        label: `${fps} fps`
      })),
    []
  )

  useEffect(() => {
    if (!open) return
    setResult(null)
    setError(null)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Let an open Select popover consume Escape before closing the modal.
      if (document.querySelector('.hc-select-list')) return
      e.preventDefault()
      e.stopPropagation()
      if (useUi.getState().exporting === null) setUi({ exportOpen: false })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  if (!open) return null

  const format = prefs.format
  const formatMeta = EXPORT_FORMATS[format]
  const kind: ExportKind = formatMeta.kind
  const isVideo = kind === 'video'
  const isGif = format === 'gif'
  const hasBitrate = format === 'mp3' || format === 'm4a'

  const activeVideoFps =
    prefs.videoFps !== null && videoFpsList.includes(prefs.videoFps) ? prefs.videoFps : settings.fps
  const activeResolution = isGif ? prefs.gifResolution : prefs.videoResolution
  const activeFps = isGif ? prefs.gifFps : activeVideoFps
  const { width: outWidth, height: outHeight } = outputSize(settings, activeResolution)
  const duration = projectDuration(project)
  const estimatedBytes = estimateBytes({
    format,
    width: outWidth,
    height: outHeight,
    fps: activeFps,
    quality: prefs.quality,
    audioKbps: prefs.audioKbps,
    duration
  })

  const showFpsAdvice = isVideo && sourceVideoFps !== null && activeFps > sourceVideoFps
  const percent = exporting !== null ? Math.max(0, Math.min(100, Math.round(exporting * 100))) : 0
  const isConverting = percent >= 100 && (format === 'mp3' || format === 'gif')
  const progressLabel = isConverting ? 'Convirtiendo…' : `Exportando ${formatMeta.label}…`
  const visibleFormats = isVideo ? VIDEO_FORMATS : AUDIO_FORMATS

  const updatePrefs = (patch: Partial<ExportPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      savePrefs(next)
      return next
    })
    setResult(null)
    setError(null)
  }

  const selectKind = (nextKind: ExportKind) => {
    if (isExporting || nextKind === kind) return
    updatePrefs({ format: nextKind === 'video' ? prefs.videoFormat : prefs.audioFormat })
  }

  const selectFormat = (nextFormat: ExportFormat) => {
    if (isExporting) return
    if (EXPORT_FORMATS[nextFormat].kind === 'video') {
      updatePrefs({ format: nextFormat, videoFormat: nextFormat })
    } else {
      updatePrefs({ format: nextFormat, audioFormat: nextFormat })
    }
  }

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isExporting) return
    const kinds: readonly ExportKind[] = ['video', 'audio']
    const nextIndex = moveSegmentedIndex(e.key, kinds.indexOf(kind), kinds.length)
    if (nextIndex === null) return
    e.preventDefault()
    const nextKind = kinds[nextIndex]!
    selectKind(nextKind)
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    buttons[nextIndex]?.focus()
  }

  const handleRadioKeyDown = <T,>(
    e: KeyboardEvent<HTMLDivElement>,
    items: readonly T[],
    current: T,
    onSelect: (value: T) => void
  ) => {
    if (isExporting) return
    const nextIndex = moveSegmentedIndex(e.key, items.indexOf(current), items.length)
    if (nextIndex === null) return
    e.preventDefault()
    onSelect(items[nextIndex]!)
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    buttons[nextIndex]?.focus()
  }

  const close = () => {
    if (!isExporting) setUi({ exportOpen: false })
  }

  const handleExport = async () => {
    if (isExporting) return
    const controller = new AbortController()
    abortRef.current = controller
    setError(null)
    setResult(null)
    try {
      const info = await actions.export({
        format,
        ...(isVideo && { resolution: activeResolution, fps: activeFps }),
        ...(isVideo && !isGif && { quality: prefs.quality }),
        ...(hasBitrate && { audioKbps: prefs.audioKbps }),
        signal: controller.signal
      })
      if (info) setResult(info)
    } catch (err) {
      if (controller.signal.aborted) {
        setError('Exportación cancelada.')
      } else {
        setError(err instanceof Error ? err.message : 'No se pudo completar la exportación.')
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  const handleCancel = () => {
    abortRef.current?.abort()
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        className="modal export-modal chamfer rise"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-dialog-title"
      >
        <header className="modal-head">
          <h2 id="export-dialog-title" className="modal-title">
            <FileOutput size={16} aria-hidden="true" /> Exportar
          </h2>
          <button
            type="button"
            className="btn ghost icon"
            onClick={close}
            disabled={isExporting}
            aria-label="Cerrar"
          >
            <X size={16} />
          </button>
        </header>

        <div
          className="export-tabs"
          role="tablist"
          aria-label="Tipo de exportación"
          onKeyDown={handleTabKeyDown}
        >
          <button
            id="export-tab-video"
            type="button"
            role="tab"
            aria-selected={isVideo}
            aria-controls="export-panel"
            tabIndex={isVideo ? 0 : -1}
            className={`export-tab${isVideo ? ' active' : ''}`}
            disabled={isExporting}
            onClick={() => selectKind('video')}
          >
            <Film size={14} aria-hidden="true" /> Video
          </button>
          <button
            id="export-tab-audio"
            type="button"
            role="tab"
            aria-selected={!isVideo}
            aria-controls="export-panel"
            tabIndex={!isVideo ? 0 : -1}
            className={`export-tab${!isVideo ? ' active' : ''}`}
            disabled={isExporting}
            onClick={() => selectKind('audio')}
          >
            <Music size={14} aria-hidden="true" /> Solo audio
          </button>
        </div>

        <div
          id="export-panel"
          className="modal-body"
          role="tabpanel"
          aria-labelledby={isVideo ? 'export-tab-video' : 'export-tab-audio'}
        >
          <div className="export-rows">
            <div className="export-row align-top">
              <span id="export-format-label" className="export-row-label">
                Formato
              </span>
              <div className="export-control-col">
                <div
                  className="export-segmented chamfer"
                  role="radiogroup"
                  aria-labelledby="export-format-label"
                  onKeyDown={(e) => handleRadioKeyDown(e, visibleFormats, format, selectFormat)}
                >
                  {visibleFormats.map((id) => {
                    const active = format === id
                    const meta = EXPORT_FORMATS[id]
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        tabIndex={active ? 0 : -1}
                        title={meta.hint}
                        className={`export-seg-btn chamfer${active ? ' active' : ''}`}
                        disabled={isExporting}
                        onClick={() => selectFormat(id)}
                      >
                        {meta.label}
                      </button>
                    )
                  })}
                </div>
                <span className="export-hint">{formatMeta.hint}</span>
              </div>
            </div>

            {isVideo && (
              <>
                <div className="export-row">
                  <label className="export-row-label" htmlFor="export-resolution">
                    Resolución
                  </label>
                  <Select
                    id="export-resolution"
                    ariaLabel="Resolución"
                    value={String(activeResolution)}
                    options={isGif ? gifResolutionOptions : videoResolutionOptions}
                    disabled={isExporting}
                    onChange={(next) => {
                      const num = Number(next)
                      if (isGif) {
                        if (isOneOf(GIF_RESOLUTIONS, num)) updatePrefs({ gifResolution: num })
                      } else {
                        if (isOneOf(VIDEO_RESOLUTIONS, num)) updatePrefs({ videoResolution: num })
                      }
                    }}
                  />
                </div>

                <div className={`export-row${showFpsAdvice ? ' align-top' : ''}`}>
                  <label className="export-row-label" htmlFor="export-fps">
                    Fotogramas
                  </label>
                  <div className="export-control-col">
                    <Select
                      id="export-fps"
                      ariaLabel="Fotogramas por segundo"
                      value={String(activeFps)}
                      options={isGif ? gifFpsOptions : videoFpsOptions}
                      disabled={isExporting}
                      onChange={(next) => {
                        const num = Number(next)
                        if (isGif) {
                          if (isOneOf(GIF_FPS, num)) updatePrefs({ gifFps: num })
                        } else if (videoFpsList.includes(num)) {
                          updatePrefs({ videoFps: num })
                        }
                      }}
                    />
                    {showFpsAdvice && (
                      <p className="export-note">
                        Tus videos son de {sourceVideoFps} fps: subir de ahí solo suaviza textos, zooms y
                        transiciones
                      </p>
                    )}
                  </div>
                </div>

                {!isGif && (
                  <div className="export-row">
                    <span id="export-quality-label" className="export-row-label">
                      Calidad
                    </span>
                    <div
                      className="export-segmented chamfer"
                      role="radiogroup"
                      aria-labelledby="export-quality-label"
                      onKeyDown={(e) =>
                        handleRadioKeyDown(e, QUALITY_IDS, prefs.quality, (quality) =>
                          updatePrefs({ quality })
                        )
                      }
                    >
                      {QUALITY_IDS.map((id) => {
                        const active = prefs.quality === id
                        return (
                          <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            tabIndex={active ? 0 : -1}
                            className={`export-seg-btn chamfer${active ? ' active' : ''}`}
                            disabled={isExporting}
                            onClick={() => updatePrefs({ quality: id })}
                          >
                            {QUALITIES[id].label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {isGif && (
                  <div className="export-notice" role="note">
                    <Info size={14} aria-hidden="true" />
                    <span>Sin sonido. Los GIF largos pesan mucho</span>
                  </div>
                )}
              </>
            )}

            {hasBitrate && (
              <div className="export-row">
                <span id="export-bitrate-label" className="export-row-label">
                  Bitrate
                </span>
                <div
                  className="export-segmented chamfer"
                  role="radiogroup"
                  aria-labelledby="export-bitrate-label"
                  onKeyDown={(e) =>
                    handleRadioKeyDown(e, AUDIO_KBPS, prefs.audioKbps, (audioKbps) =>
                      updatePrefs({ audioKbps })
                    )
                  }
                >
                  {AUDIO_KBPS.map((kbps) => {
                    const active = prefs.audioKbps === kbps
                    return (
                      <button
                        key={kbps}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        tabIndex={active ? 0 : -1}
                        className={`export-seg-btn chamfer${active ? ' active' : ''}`}
                        disabled={isExporting}
                        onClick={() => updatePrefs({ audioKbps: kbps })}
                      >
                        {kbps} kbps
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="export-summary">
            <div className="export-stat">
              <span className="export-stat-label">{isVideo ? 'Dimensiones' : 'Salida'}</span>
              <span className="export-stat-value">
                {isVideo ? `${outWidth} × ${outHeight} · ${activeFps} fps` : 'Solo audio'}
              </span>
            </div>
            <div className="export-stat">
              <span className="export-stat-label">Duración</span>
              <span className="export-stat-value">{formatDuration(duration)}</span>
            </div>
            <div className="export-stat">
              <span className="export-stat-label">Tamaño aprox.</span>
              <span className="export-stat-value">{formatSize(estimatedBytes, duration)}</span>
            </div>
          </div>

          {isExporting && (
            <div className="export-progress" role="status" aria-live="polite">
              <div className="export-progress-head">
                <span>{progressLabel}</span>
                <strong>{percent}%</strong>
              </div>
              <div className="export-bar">
                <div
                  className={`export-bar-fill${isConverting ? ' converting' : ''}`}
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          )}

          {!isExporting && error && (
            <div className="export-banner error" role="alert">
              <CircleAlert size={16} aria-hidden="true" />
              <div className="export-banner-content">
                <strong>No se completó la exportación</strong>
                <span>{error}</span>
              </div>
            </div>
          )}

          {!isExporting && result && (
            <div className="export-banner success" role="status">
              <CircleCheck size={16} aria-hidden="true" />
              <div className="export-banner-content">
                <strong>Exportación lista</strong>
                <span>
                  {fileName(result.path)} ·{' '}
                  {result.width > 0 && result.height > 0
                    ? `${result.width} × ${result.height}`
                    : 'Solo audio'}{' '}
                  · {formatDuration(result.duration)}
                </span>
              </div>
            </div>
          )}
        </div>

        <footer className="modal-foot">
          {isExporting ? (
            <button type="button" className="btn danger" onClick={handleCancel}>
              Cancelar
            </button>
          ) : result ? (
            <>
              <button type="button" className="btn ghost" onClick={close}>
                Cerrar
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => void bridge.showInFolder(result.path)}
              >
                <FolderOpen size={14} aria-hidden="true" /> Mostrar en carpeta
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn ghost" onClick={close}>
                Cerrar
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={duration <= 0}
                onClick={() => void handleExport()}
              >
                <FileOutput size={14} aria-hidden="true" /> Exportar {formatMeta.label}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  )
}
