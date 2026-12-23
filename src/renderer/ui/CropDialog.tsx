import { Check, Crop as CropIcon, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { defaultCrop, findClip, type Crop } from '../../core/model.ts'
import { currentTime, pool, run, setUi, useProject, useUi } from '../app.ts'
import './dialogs.css'
import './crop.css'

type RatioId = 'free' | 'original' | '16:9' | '9:16' | '1:1' | '4:5'
type DragHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

interface BoxRect {
  x1: number
  y1: number
  x2: number
  y2: number
}

interface MediaSize {
  width: number
  height: number
}

interface DragState {
  pointerId: number
  handle: DragHandle
  startX: number
  startY: number
  startBox: BoxRect
}

const MIN_FRAC = 0.05
const MAX_EDGE = 1 - MIN_FRAC
const MAX_CANVAS_SIDE = 1920

const RATIOS: readonly { id: RatioId; label: string; value: number | null }[] = [
  { id: 'free', label: 'Libre', value: null },
  { id: 'original', label: 'Original', value: null },
  { id: '16:9', label: '16:9', value: 16 / 9 },
  { id: '9:16', label: '9:16', value: 9 / 16 },
  { id: '1:1', label: '1:1', value: 1 },
  { id: '4:5', label: '4:5', value: 4 / 5 }
]

const HANDLES: readonly DragHandle[] = ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w']

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.max(min, Math.min(max, value))
}

function roundFrac(value: number): number {
  return Math.round(value * 100000) / 100000
}

function sanitizeCrop(crop: Crop): Crop {
  const left = clamp(roundFrac(crop.left), 0, MAX_EDGE)
  let right = clamp(roundFrac(crop.right), 0, Math.floor(Math.max(0, MAX_EDGE - left) * 100000) / 100000)
  if (left + right > MAX_EDGE) right = Math.max(0, right - 0.00001)
  const top = clamp(roundFrac(crop.top), 0, MAX_EDGE)
  let bottom = clamp(roundFrac(crop.bottom), 0, Math.floor(Math.max(0, MAX_EDGE - top) * 100000) / 100000)
  if (top + bottom > MAX_EDGE) bottom = Math.max(0, bottom - 0.00001)
  return { left, top, right, bottom }
}

function cropToBox(crop: Crop): BoxRect {
  const safe = sanitizeCrop(crop)
  return {
    x1: safe.left,
    y1: safe.top,
    x2: 1 - safe.right,
    y2: 1 - safe.bottom
  }
}

function boxToCrop(box: BoxRect): Crop {
  return sanitizeCrop({
    left: box.x1,
    top: box.y1,
    right: 1 - box.x2,
    bottom: 1 - box.y2
  })
}

/** Normalized width/height ratio corresponding to a pixel aspect ratio on the given image. */
function normalizedRatio(ratioId: RatioId, media: MediaSize): number | null {
  if (ratioId === 'free' || media.width <= 0 || media.height <= 0) return null
  const imageAspect = media.width / media.height
  if (ratioId === 'original') return 1
  const entry = RATIOS.find((r) => r.id === ratioId)
  if (!entry?.value) return null
  return entry.value / imageAspect
}

function fitBoxToRatio(box: BoxRect, normRatio: number): BoxRect {
  const cx = (box.x1 + box.x2) / 2
  const cy = (box.y1 + box.y2) / 2
  const curW = box.x2 - box.x1
  const curH = box.y2 - box.y1

  let w = curW
  let h = curH
  if (curW / curH > normRatio) {
    w = curH * normRatio
  } else {
    h = curW / normRatio
  }

  const maxW = Math.min(1, normRatio)
  const minW = Math.min(maxW, Math.max(MIN_FRAC, MIN_FRAC * normRatio))
  w = clamp(w, minW, maxW)
  h = w / normRatio

  const x1 = clamp(cx - w / 2, 0, 1 - w)
  const y1 = clamp(cy - h / 2, 0, 1 - h)
  return { x1, y1, x2: x1 + w, y2: y1 + h }
}

function largestBox(around: BoxRect, normRatio: number): BoxRect {
  const w = Math.min(1, normRatio)
  const h = w / normRatio
  const x1 = clamp((around.x1 + around.x2 - w) / 2, 0, 1 - w)
  const y1 = clamp((around.y1 + around.y2 - h) / 2, 0, 1 - h)
  return { x1, y1, x2: x1 + w, y2: y1 + h }
}

function resizeBox(
  start: BoxRect,
  handle: DragHandle,
  dx: number,
  dy: number,
  normRatio: number | null
): BoxRect {
  const startW = start.x2 - start.x1
  const startH = start.y2 - start.y1

  if (handle === 'move') {
    const x1 = clamp(start.x1 + dx, 0, 1 - startW)
    const y1 = clamp(start.y1 + dy, 0, 1 - startH)
    return { x1, y1, x2: x1 + startW, y2: y1 + startH }
  }

  if (normRatio === null) {
    let { x1, y1, x2, y2 } = start
    if (handle.includes('w')) x1 = clamp(start.x1 + dx, 0, start.x2 - MIN_FRAC)
    if (handle.includes('e')) x2 = clamp(start.x2 + dx, start.x1 + MIN_FRAC, 1)
    if (handle.includes('n')) y1 = clamp(start.y1 + dy, 0, start.y2 - MIN_FRAC)
    if (handle.includes('s')) y2 = clamp(start.y2 + dy, start.y1 + MIN_FRAC, 1)
    return { x1, y1, x2, y2 }
  }

  const minW = Math.max(MIN_FRAC, MIN_FRAC * normRatio)

  // Corner drag: keep opposite corner anchored while locking pixel aspect ratio.
  if (handle.length === 2) {
    const sx = handle.includes('e') ? 1 : -1
    const sy = handle.includes('s') ? 1 : -1
    const ax = sx === 1 ? start.x1 : start.x2
    const ay = sy === 1 ? start.y1 : start.y2
    const maxW = sx === 1 ? 1 - ax : ax
    const maxH = sy === 1 ? 1 - ay : ay
    const allowedMaxW = Math.min(maxW, maxH * normRatio)

    const rawW = Math.max(0, startW + sx * dx)
    const rawH = Math.max(0, startH + sy * dy)
    const desiredW =
      Math.abs(rawW - startW) >= Math.abs(rawH - startH) * normRatio ? rawW : rawH * normRatio

    const w = clamp(desiredW, Math.min(minW, allowedMaxW), allowedMaxW)
    const h = w / normRatio
    const x1 = sx === 1 ? ax : ax - w
    const y1 = sy === 1 ? ay : ay - h
    return { x1, y1, x2: x1 + w, y2: y1 + h }
  }

  // Edge drag with locked ratio: anchor opposite edge and center perpendicular axis.
  if (handle === 'e' || handle === 'w') {
    const isEast = handle === 'e'
    const anchorX = isEast ? start.x1 : start.x2
    const maxW = Math.min(isEast ? 1 - anchorX : anchorX, normRatio)
    const rawW = startW + (isEast ? dx : -dx)
    const w = clamp(rawW, Math.min(minW, maxW), maxW)
    const h = w / normRatio
    const cy = (start.y1 + start.y2) / 2
    const y1 = clamp(cy - h / 2, 0, 1 - h)
    const x1 = isEast ? anchorX : anchorX - w
    return { x1, y1, x2: x1 + w, y2: y1 + h }
  }

  const isSouth = handle === 's'
  const anchorY = isSouth ? start.y1 : start.y2
  const maxH = Math.min(isSouth ? 1 - anchorY : anchorY, 1 / normRatio)
  const minH = Math.max(MIN_FRAC, MIN_FRAC / normRatio)
  const rawH = startH + (isSouth ? dy : -dy)
  const h = clamp(rawH, Math.min(minH, maxH), maxH)
  const w = h * normRatio
  const cx = (start.x1 + start.x2) / 2
  const x1 = clamp(cx - w / 2, 0, 1 - w)
  const y1 = isSouth ? anchorY : anchorY - h
  return { x1, y1, x2: x1 + w, y2: y1 + h }
}

export function CropDialog() {
  const clipId = useUi((s) => s.cropClipId)
  const project = useProject()

  const found = clipId ? findClip(project, clipId) : null
  const clip = found?.clip ?? null
  const asset =
    clip?.assetId ? (project.assets.find((a) => a.id === clip.assetId) ?? null) : null

  const [crop, setCrop] = useState<Crop>(defaultCrop)
  const [ratio, setRatio] = useState<RatioId>('free')
  const [mediaSize, setMediaSize] = useState<MediaSize>({ width: 0, height: 0 })
  const [stageSize, setStageSize] = useState<MediaSize>({ width: 0, height: 0 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null)
  const resetBtnRef = useRef<HTMLButtonElement | null>(null)

  const close = useCallback(() => {
    setUi({ cropClipId: null })
  }, [])

  const apply = useCallback(() => {
    if (!clipId) return
    const safe = sanitizeCrop(crop)
    run('clip.update', { clipIds: [clipId], crop: safe })
    setUi({ cropClipId: null })
  }, [clipId, crop])

  const reset = useCallback(() => {
    setRatio('free')
    setCrop(defaultCrop())
  }, [])

  // Initialize crop state when opening a clip.
  useEffect(() => {
    if (!clipId || !clip) return
    setCrop(sanitizeCrop(clip.crop))
    setRatio('free')
    setError(null)
  }, [clipId])

  // Track available stage space so the frame always fits without overflow.
  const ready = Boolean(clipId && clip && asset && (asset.kind === 'image' || asset.kind === 'video'))
  useEffect(() => {
    if (!ready) return
    const el = stageRef.current
    if (!el) return
    const update = () => {
      const style = window.getComputedStyle(el)
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
      setStageSize({
        width: Math.max(0, el.clientWidth - padX),
        height: Math.max(0, el.clientHeight - padY)
      })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ready])

  // Load and draw the full uncropped frame of the clip.
  useEffect(() => {
    if (!clipId || !clip || !asset || (asset.kind !== 'image' && asset.kind !== 'video')) return
    let cancelled = false
    setLoading(true)
    setError(null)
    setMediaSize({
      width: asset.width || 1920,
      height: asset.height || 1080
    })

    const drawToCanvas = (
      naturalW: number,
      naturalH: number,
      paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
    ) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const scale = Math.min(1, MAX_CANVAS_SIDE / Math.max(naturalW, naturalH, 1))
      const w = Math.max(2, Math.round(naturalW * scale))
      const h = Math.max(2, Math.round(naturalH * scale))
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, w, h)
      paint(ctx, w, h)
      setMediaSize({ width: naturalW, height: naturalH })
    }

    const load = async () => {
      try {
        if (asset.kind === 'image') {
          const bmp = await pool.image(asset)
          if (cancelled) return
          drawToCanvas(bmp.width, bmp.height, (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h))
        } else {
          const sink = await pool.videoSink(asset)
          if (cancelled) return
          if (!sink) throw new Error('No se puede decodificar el video.')
          const minSource = clip.sourceIn
          const maxSource = clip.sourceIn + clip.duration * clip.speed
          const rawTime = clip.sourceIn + (currentTime() - clip.start) * clip.speed
          let targetTime = clamp(rawTime, minSource, maxSource)
          if (asset.duration > 0) {
            targetTime = clamp(targetTime, 0, Math.max(0, asset.duration - 0.001))
          }
          let sample = await sink.getSample(targetTime)
          if (!sample && targetTime > 0) {
            sample = await sink.getSample(Math.max(0, minSource))
          }
          if (!sample) {
            sample = await sink.getSample(0)
          }
          if (cancelled) {
            sample?.close()
            return
          }
          if (!sample) throw new Error('No se pudo obtener el fotograma del clip.')
          try {
            const natW = sample.displayWidth || asset.width || 1920
            const natH = sample.displayHeight || asset.height || 1080
            drawToCanvas(natW, natH, (ctx, w, h) => sample.draw(ctx, 0, 0, w, h))
          } finally {
            sample.close()
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo cargar el fotograma.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [clipId, asset?.id, asset?.proxyPath])

  // Keyboard shortcuts: Escape cancels, Enter applies.
  useEffect(() => {
    if (!clipId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      } else if (e.key === 'Enter') {
        const active = document.activeElement
        if (active === cancelBtnRef.current || active === resetBtnRef.current) return
        e.preventDefault()
        e.stopPropagation()
        apply()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [clipId, close, apply])

  if (!clipId || !clip || !asset || (asset.kind !== 'image' && asset.kind !== 'video')) {
    return null
  }

  const natW = mediaSize.width || asset.width || 1920
  const natH = mediaSize.height || asset.height || 1080
  const fitScale =
    stageSize.width > 0 && stageSize.height > 0
      ? Math.min(stageSize.width / natW, stageSize.height / natH)
      : 0
  const dispW = fitScale > 0 ? Math.max(1, Math.floor(natW * fitScale)) : 0
  const dispH = fitScale > 0 ? Math.max(1, Math.floor(natH * fitScale)) : 0

  const resultW = Math.max(1, Math.round((1 - crop.left - crop.right) * natW))
  const resultH = Math.max(1, Math.round((1 - crop.top - crop.bottom) * natH))

  const handleRatioSelect = (nextRatio: RatioId) => {
    setRatio(nextRatio)
    const norm = normalizedRatio(nextRatio, { width: natW, height: natH })
    if (norm !== null) {
      // Siempre el mayor recorte posible con esa proporción: ajustar dentro del anterior
      // encogía la imagen con cada cambio. Se conserva por dónde estaba centrado.
      setCrop((prev) => boxToCrop(largestBox(cropToBox(prev), norm)))
    }
  }

  const startDrag = (handle: DragHandle) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      pointerId: e.pointerId,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startBox: cropToBox(crop)
    }
    setDragging(true)
  }

  const handleDragMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const frame = frameRef.current
    if (!frame) return
    const rect = frame.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const dx = (e.clientX - drag.startX) / rect.width
    const dy = (e.clientY - drag.startY) / rect.height
    const norm = normalizedRatio(ratio, { width: natW, height: natH })
    const nextBox = resizeBox(drag.startBox, drag.handle, dx, dy, norm)
    setCrop(boxToCrop(nextBox))
  }

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null
    setDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const cropStyle = {
    left: `${crop.left * 100}%`,
    top: `${crop.top * 100}%`,
    right: `${crop.right * 100}%`,
    bottom: `${crop.bottom * 100}%`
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
        className="modal crop-modal chamfer rise"
        role="dialog"
        aria-modal="true"
        aria-labelledby="crop-dialog-title"
      >
        <header className="modal-head">
          <h2 id="crop-dialog-title" className="modal-title">
            <CropIcon size={16} /> Recortar clip
          </h2>
          <div className="crop-head-meta">
            <span className="crop-size-badge" aria-live="polite">
              {resultW} × {resultH} px
            </span>
            <button
              type="button"
              className="btn ghost icon"
              onClick={close}
              aria-label="Cerrar"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="crop-body">
          <div className="crop-ratios" role="radiogroup" aria-label="Proporción">
            <span className="crop-ratios-label">Proporción</span>
            {RATIOS.map((item) => {
              const active = ratio === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`btn ${active ? 'active' : ''}`}
                  onClick={() => handleRatioSelect(item.id)}
                >
                  {item.label}
                </button>
              )
            })}
          </div>

          <div ref={stageRef} className="crop-stage">
            {error && (
              <div className="crop-status error" role="alert">
                {error}
              </div>
            )}

            <div
              ref={frameRef}
              className="crop-frame"
              style={{
                width: dispW || undefined,
                height: dispH || undefined,
                display: error ? 'none' : undefined
              }}
            >
              <canvas ref={canvasRef} className="crop-canvas" />

              {!loading && dispW > 0 && dispH > 0 && (
                <>
                  <div className="crop-shade-clip" aria-hidden="true">
                    <div className="crop-shade" style={cropStyle} />
                  </div>

                  <div
                    className={`crop-box${dragging ? ' dragging' : ''}`}
                    style={cropStyle}
                    onPointerDown={startDrag('move')}
                    onPointerMove={handleDragMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                  >
                    <div className="crop-grid" aria-hidden="true">
                      <span className="crop-grid-line crop-grid-v1" />
                      <span className="crop-grid-line crop-grid-v2" />
                      <span className="crop-grid-line crop-grid-h1" />
                      <span className="crop-grid-line crop-grid-h2" />
                    </div>

                    {HANDLES.map((handle) => (
                      <div
                        key={handle}
                        className={`crop-handle crop-handle-${handle}`}
                        onPointerDown={startDrag(handle)}
                        onPointerMove={handleDragMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <footer className="modal-foot crop-foot">
          <button
            ref={resetBtnRef}
            type="button"
            className="btn ghost"
            onClick={reset}
          >
            <RotateCcw size={14} /> Restablecer
          </button>
          <div className="crop-foot-actions">
            <button
              ref={cancelBtnRef}
              type="button"
              className="btn ghost"
              onClick={close}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={apply}
            >
              <Check size={14} /> Aplicar
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
