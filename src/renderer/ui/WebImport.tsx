import { CircleAlert, Download, Film, Music, Search, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { WebMediaInfo } from '../../shared/ipc.ts'
import { useWeb, web } from '../webStore.ts'
import { Select, type SelectOption } from './controls/Select.tsx'

type DownloadKind = 'video' | 'audio'

function defaultKind(info: WebMediaInfo | null): DownloadKind {
  return info && info.heights.length === 0 ? 'audio' : 'video'
}

function defaultQuality(info: WebMediaInfo | null): string {
  if (!info || info.heights.length === 0) return 'best'
  return info.heights.includes(1080) ? '1080' : 'best'
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function qualityHint(height: number): string | undefined {
  if (height >= 2160) return '4K'
  if (height >= 1440) return '2K'
  if (height >= 1080) return 'Full HD'
  if (height >= 720) return 'HD'
  return undefined
}

function clampPercent(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0
  return Math.max(0, Math.min(100, Math.round(fraction * 100)))
}

export function WebImport({ open }: { open: boolean }) {
  const url = useWeb((s) => s.url)
  const status = useWeb((s) => s.status)
  const info = useWeb((s) => s.info)
  const progress = useWeb((s) => s.progress)
  const step = useWeb((s) => s.step)
  const error = useWeb((s) => s.error)

  const [kind, setKind] = useState<DownloadKind>(() => defaultKind(useWeb.getState().info))
  const [quality, setQuality] = useState<string>(() => defaultQuality(useWeb.getState().info))
  const [thumbError, setThumbError] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)
  const wasOpenRef = useRef(open)
  const qualityId = useId()

  // Focus the URL field when the user opens the panel in idle state.
  useEffect(() => {
    if (open && !wasOpenRef.current && status === 'idle') {
      inputRef.current?.focus()
    }
    wasOpenRef.current = open
  }, [open, status])

  // Sync default format and resolution whenever a new link result arrives.
  useEffect(() => {
    setThumbError(false)
    if (!info) return
    setKind(defaultKind(info))
    setQuality(defaultQuality(info))
  }, [info])

  const hasVideo = Boolean(info && info.heights.length > 0)

  const qualityOptions = useMemo<SelectOption[]>(() => {
    const options: SelectOption[] = [{ value: 'best', label: 'La mejor' }]
    if (!info) return options
    const seen = new Set<number>()
    for (const height of info.heights) {
      if (seen.has(height)) continue
      seen.add(height)
      options.push({
        value: String(height),
        label: `${height}p`,
        hint: qualityHint(height)
      })
    }
    return options
  }, [info])

  const subtitle = useMemo(() => {
    if (!info) return ''
    return [info.uploader.trim(), info.site.trim()].filter(Boolean).join(' · ')
  }, [info])

  const percent = clampPercent(progress)
  const isSearching = status === 'searching'
  const isDownloading = status === 'downloading'
  const canSearch = url.trim().length > 0 && !isSearching && !isDownloading

  const handleDownload = () => {
    if (kind === 'audio' || !hasVideo) {
      void web.download({ kind: 'audio' })
      return
    }
    const maxHeight = quality === 'best' ? null : Number(quality)
    void web.download({ kind: 'video', maxHeight: Number.isFinite(maxHeight) ? maxHeight : null })
  }

  return (
    <div className={`web-collapse${open ? ' is-open' : ''}`} aria-hidden={!open}>
      <div className="web-collapse-inner" inert={!open}>
        <section className="web-panel chamfer" aria-label="Importar desde un enlace">
          <div className="web-search-row">
            <div className="web-input-wrap">
              <input
                ref={inputRef}
                type="text"
                className="web-url-input"
                value={url}
                disabled={isDownloading}
                placeholder="Pega un enlace…"
                aria-label="Enlace del video o audio"
                title="Pega el enlace de un video o audio y pulsa Enter"
                onChange={(e) => web.setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void web.search()
                  } else if (e.key === 'Escape') {
                    e.currentTarget.blur()
                  }
                }}
              />
              {url && !isDownloading && (
                <button
                  type="button"
                  className="btn ghost icon web-url-clear"
                  title="Limpiar enlace"
                  aria-label="Limpiar enlace"
                  onClick={() => {
                    web.setUrl('')
                    inputRef.current?.focus()
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn web-search-btn"
              disabled={!canSearch}
              title="Consultar información y calidades disponibles"
              onClick={() => void web.search()}
            >
              <Search size={13} /> Buscar
            </button>
          </div>

          {isSearching && (
            <div className="web-searching" role="status" aria-live="polite">
              <div className="web-searching-head">
                <span className="web-hex-loader" aria-hidden="true">
                  <span className="web-hex-outer hexagon" />
                  <span className="web-hex-inner hexagon" />
                </span>
                <div className="web-searching-copy">
                  <span className="web-searching-title">Consultando el enlace…</span>
                  {step && progress <= 0 && <span className="web-searching-step">{step}</span>}
                </div>
                <button
                  type="button"
                  className="btn ghost danger web-cancel-mini"
                  title="Cancelar la consulta"
                  onClick={() => web.cancel()}
                >
                  Cancelar
                </button>
              </div>
              {progress > 0 && (
                <>
                  <div className="web-progress-head">
                    <span className="web-progress-step">{step || 'Preparando componente'}</span>
                    <span className="web-progress-pct">{percent}%</span>
                  </div>
                  <div
                    className="web-progress-track chamfer"
                    role="progressbar"
                    aria-label="Progreso de preparación"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                  >
                    <div className="web-progress-fill" style={{ width: `${percent}%` }} />
                  </div>
                </>
              )}
            </div>
          )}

          {status === 'ready' && info && (
            <div className="web-result rise">
              <div className="web-media">
                <div className="web-thumb chamfer">
                  {info.thumbnail && !thumbError ? (
                    <img
                      src={info.thumbnail}
                      alt=""
                      className="web-thumb-img"
                      onError={() => setThumbError(true)}
                    />
                  ) : hasVideo ? (
                    <Film size={20} aria-hidden="true" />
                  ) : (
                    <Music size={20} aria-hidden="true" />
                  )}
                  {info.duration > 0 && (
                    <span className="web-thumb-dur">{formatDuration(info.duration)}</span>
                  )}
                </div>

                <div className="web-media-meta">
                  <span className="web-media-title" title={info.title}>
                    {info.title}
                  </span>
                  {subtitle && (
                    <span className="web-media-sub" title={subtitle}>
                      {subtitle}
                    </span>
                  )}
                </div>
              </div>

              <div className="web-format-row" role="radiogroup" aria-label="Tipo de descarga">
                <button
                  type="button"
                  role="radio"
                  aria-checked={kind === 'video'}
                  disabled={!hasVideo}
                  className={`btn web-format-btn kind-video${kind === 'video' ? ' active' : ''}`}
                  title={
                    hasVideo
                      ? 'Descargar como video con audio'
                      : 'Este enlace solo ofrece audio'
                  }
                  onClick={() => setKind('video')}
                >
                  <Film size={13} /> Video
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={kind === 'audio'}
                  className={`btn web-format-btn kind-audio${kind === 'audio' ? ' active' : ''}`}
                  title="Descargar solo el audio"
                  onClick={() => setKind('audio')}
                >
                  <Music size={13} /> Audio
                </button>
              </div>

              {kind === 'video' && hasVideo && (
                <div className="web-quality-row">
                  <label htmlFor={qualityId}>Calidad</label>
                  <Select
                    id={qualityId}
                    ariaLabel="Calidad del video"
                    title="Elige la resolución máxima para la descarga"
                    value={quality}
                    options={qualityOptions}
                    onChange={setQuality}
                  />
                </div>
              )}

              <button
                type="button"
                className="btn primary web-download-btn"
                title="Descargar y añadir el archivo a Medios"
                onClick={handleDownload}
              >
                <Download size={14} /> Descargar
              </button>
            </div>
          )}

          {isDownloading && (
            <div className="web-downloading rise" role="status" aria-live="polite">
              {info && (
                <span className="web-downloading-title" title={info.title}>
                  {info.title}
                </span>
              )}
              <div className="web-progress-head">
                <span className="web-progress-step">{step || 'Descargando…'}</span>
                <span className="web-progress-pct">{percent}%</span>
              </div>
              <div
                className="web-progress-track chamfer"
                role="progressbar"
                aria-label="Progreso de descarga"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
              >
                <div
                  className={`web-progress-fill${progress <= 0 ? ' indeterminate' : ''}`}
                  style={progress > 0 ? { width: `${percent}%` } : undefined}
                />
              </div>
              <button
                type="button"
                className="btn danger web-cancel-btn"
                title="Detener la descarga en curso"
                onClick={() => web.cancel()}
              >
                Cancelar
              </button>
            </div>
          )}

          {error && (status === 'idle' || status === 'ready') && (
            <div className="web-error" role="alert">
              <CircleAlert size={14} aria-hidden="true" />
              <span className="web-error-text">{error}</span>
            </div>
          )}

          <p className="web-legal">Descarga solo lo que tengas derecho a usar.</p>
        </section>
      </div>
    </div>
  )
}
