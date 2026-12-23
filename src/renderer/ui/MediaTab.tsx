import {
  Film,
  Image as ImageIcon,
  Link,
  Music,
  Plus,
  Sparkles,
  Trash2,
  FileInput
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type Asset } from '../../core/model.ts'
import { actions, pool, run, useProject } from '../app.ts'
import { useWeb } from '../webStore.ts'
import { WebImport } from './WebImport.tsx'
import './media.css'

type MediaFilter = 'all' | Asset['kind']

const FILTER_KEY = 'hexcut:media:filter'
const VALID_FILTERS: readonly MediaFilter[] = ['all', 'video', 'image', 'audio']

const FILTER_OPTIONS: readonly {
  id: MediaFilter
  label: string
  emptyLabel: string
  tip: string
}[] = [
  { id: 'all', label: 'Todos', emptyLabel: 'No hay medios todavía', tip: 'Mostrar todos los medios' },
  { id: 'video', label: 'Videos', emptyLabel: 'No hay videos todavía', tip: 'Mostrar solo videos' },
  { id: 'image', label: 'Imágenes', emptyLabel: 'No hay imágenes todavía', tip: 'Mostrar solo imágenes' },
  { id: 'audio', label: 'Audio', emptyLabel: 'No hay audios todavía', tip: 'Mostrar solo audios' }
]

function isMediaFilter(value: unknown): value is MediaFilter {
  return typeof value === 'string' && VALID_FILTERS.includes(value as MediaFilter)
}

function readStoredFilter(): MediaFilter {
  try {
    const raw = window.localStorage.getItem(FILTER_KEY)
    return isMediaFilter(raw) ? raw : 'all'
  } catch {
    return 'all'
  }
}

function writeStoredFilter(filter: MediaFilter): void {
  try {
    window.localStorage.setItem(FILTER_KEY, filter)
  } catch {
    // Ignore storage quota or privacy restrictions.
  }
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function AssetThumbnail({ asset }: { asset: Asset }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (asset.kind === 'audio') return
    let cancelled = false
    setFailed(false)

    const draw = async () => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const w = canvas.width
      const h = canvas.height
      ctx.clearRect(0, 0, w, h)

      try {
        if (asset.kind === 'image') {
          const bmp = await pool.image(asset)
          if (cancelled) return
          const scale = Math.max(w / bmp.width, h / bmp.height)
          const dw = bmp.width * scale
          const dh = bmp.height * scale
          ctx.drawImage(bmp, (w - dw) / 2, (h - dh) / 2, dw, dh)
        } else {
          const sink = await pool.videoSink(asset)
          if (cancelled || !sink) {
            if (!cancelled) setFailed(true)
            return
          }
          const sample = await sink.getSample(Math.min(1, asset.duration / 2))
          if (!sample) {
            if (!cancelled) setFailed(true)
            return
          }
          try {
            if (!cancelled) sample.draw(ctx, 0, 0, w, h)
          } finally {
            sample.close()
          }
        }
      } catch {
        if (!cancelled) setFailed(true)
      }
    }

    void draw()
    return () => {
      cancelled = true
    }
  }, [asset])

  const aiBadge =
    asset.ai === true ? (
      <span
        className="asset-ai-badge hexagon"
        title="Añadido por la IA"
        aria-label="Añadido por la IA"
      >
        <Sparkles size={11} aria-hidden="true" />
      </span>
    ) : null

  if (asset.kind === 'audio') {
    return (
      <div className="asset-thumb asset-thumb-audio">
        {aiBadge}
        <span className="asset-audio-bars" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <Music size={21} aria-hidden="true" />
        <span className="asset-audio-bars" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="asset-badge">{formatDuration(asset.duration)}</span>
      </div>
    )
  }

  return (
    <div className="asset-thumb">
      {aiBadge}
      {failed ? (
        <span className="asset-thumb-fallback">
          {asset.kind === 'image' ? <ImageIcon size={20} /> : <Film size={20} />}
        </span>
      ) : (
        <canvas ref={canvasRef} width={160} height={90} />
      )}
      <span className="asset-badge">
        {asset.kind === 'image' ? 'Imagen' : formatDuration(asset.duration)}
      </span>
    </div>
  )
}

export function MediaTab() {
  const project = useProject()
  const webStatus = useWeb((s) => s.status)

  const [filter, setFilter] = useState<MediaFilter>(readStoredFilter)
  const [webOpen, setWebOpen] = useState<boolean>(() => {
    const state = useWeb.getState()
    return state.status !== 'idle' || state.info !== null || state.error !== null
  })

  const selectFilter = (next: MediaFilter) => {
    setFilter(next)
    writeStoredFilter(next)
  }

  const counts = useMemo(() => {
    let video = 0
    let image = 0
    let audio = 0
    for (const asset of project.assets) {
      if (asset.kind === 'video') video++
      else if (asset.kind === 'image') image++
      else if (asset.kind === 'audio') audio++
    }
    return { all: project.assets.length, video, image, audio }
  }, [project.assets])

  const filteredAssets = useMemo(() => {
    if (filter === 'all') return project.assets
    return project.assets.filter((asset) => asset.kind === filter)
  }, [project.assets, filter])

  const activeFilterOption = FILTER_OPTIONS.find((item) => item.id === filter) ?? FILTER_OPTIONS[0]!
  const webActive = webStatus === 'searching' || webStatus === 'downloading'

  return (
    <div className="rise media-tab">
      <div className="media-header">
        <button
          type="button"
          className="btn primary media-import-btn"
          onClick={() => void actions.importFiles()}
          title="Elegir videos, imágenes o archivos de audio desde tu equipo"
        >
          <FileInput size={14} /> Importar
        </button>
        <button
          type="button"
          className={`btn media-link-btn${webOpen ? ' active' : ''}`}
          aria-expanded={webOpen}
          title="Descargar un video o audio desde un enlace web"
          onClick={() => setWebOpen((open) => !open)}
        >
          <Link size={14} />
          <span className="media-link-btn-label">Desde un enlace</span>
          {!webOpen && webActive && <span className="media-link-dot hexagon" aria-hidden="true" />}
        </button>
      </div>

      <WebImport open={webOpen} />

      <div className="media-filters" role="tablist" aria-label="Filtrar medios por tipo">
        {FILTER_OPTIONS.map((option) => {
          const active = filter === option.id
          const count = counts[option.id]
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`media-filter-btn${active ? ' active' : ''}`}
              title={`${option.tip} (${count})`}
              onClick={() => selectFilter(option.id)}
            >
              <span className="media-filter-label">{option.label}</span>{' '}
              <span className="media-filter-count">{count}</span>
            </button>
          )
        })}
      </div>

      {project.assets.length === 0 ? (
        <div className="empty">
          Aún no hay archivos aquí. Pulsa <strong>Importar</strong>, usa{' '}
          <strong>Desde un enlace</strong> o arrastra tus videos, fotos o música a la ventana.
        </div>
      ) : filteredAssets.length === 0 ? (
        <div className="media-empty">
          <span>{activeFilterOption.emptyLabel}</span>
          <button
            type="button"
            className="btn media-empty-btn"
            title="Quitar filtro y mostrar todos los medios"
            onClick={() => selectFilter('all')}
          >
            Ver todos
          </button>
        </div>
      ) : (
        <div className="asset-grid">
          {filteredAssets.map((asset) => (
            <div
              key={asset.id}
              className="asset-card chamfer"
              draggable
              title={`${asset.name} — Arrastra a la línea de tiempo o haz doble clic para añadir`}
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-hexcut-asset', asset.id)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onDoubleClick={() => actions.addToTimeline(asset.id)}
            >
              <AssetThumbnail asset={asset} />
              <span className={`asset-kind-bar ${asset.kind}`} />
              <div className="asset-actions">
                <button
                  type="button"
                  className="btn ghost icon"
                  title="Añadir a la línea de tiempo"
                  aria-label="Añadir a la línea de tiempo"
                  onClick={(e) => {
                    e.stopPropagation()
                    actions.addToTimeline(asset.id)
                  }}
                >
                  <Plus size={14} />
                </button>
                <button
                  type="button"
                  className="btn ghost icon danger"
                  title="Quitar de la biblioteca"
                  aria-label="Quitar de la biblioteca"
                  onClick={(e) => {
                    e.stopPropagation()
                    run('asset.remove', { assetId: asset.id })
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="asset-meta">
                <span className="asset-name">{asset.name}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
