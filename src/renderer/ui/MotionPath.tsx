import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { EPS, type Clip } from '../../core/model.ts'
import { motionPoints, poseAt } from '../../core/motion.ts'
import { previewCanvas, run, seek, usePlayer, useProject } from '../app.ts'
import './motion.css'

const SAMPLES_PER_SEGMENT = 24
const DRAG_THRESHOLD_PX = 4
const CENTER_SNAP_PX = 7

interface HandleDrag {
  pointerId: number
  index: number
  clipId: string
  time: number
  startClientX: number
  startClientY: number
  originX: number
  originY: number
  moved: boolean
  locked: boolean
  key: string
}

export interface MotionPathProps {
  clip: Clip
  locked: boolean
  width: number
  height: number
  onGuides?: (guides: { x: boolean; y: boolean }) => void
}

const clampCoord = (value: number) => Math.max(-3, Math.min(3, value))
const formatSeconds = (seconds: number) => `${seconds.toFixed(2)} s`

export function MotionPath({ clip, locked, width, height, onGuides }: MotionPathProps) {
  const project = useProject()
  const { time } = usePlayer()
  const dragRef = useRef<HandleDrag | null>(null)
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)

  const points = motionPoints(clip)
  if (points.length === 0 || width <= 0 || height <= 0) return null

  const fps = project.settings.fps
  const frame = 1 / fps
  const lastVisible = Math.max(0, clip.duration - frame)

  const rawLocal = time - clip.start
  const local = Math.max(0, Math.min(clip.duration, rawLocal))
  const nearClip = rawLocal >= -EPS && rawLocal <= clip.duration + EPS

  let activeIndex = -1
  if (nearClip) {
    let bestDist = frame * 1.5
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(points[i]!.time - local)
      if (dist < bestDist) {
        bestDist = dist
        activeIndex = i
      }
    }
  }

  // Matches compositor.ts: x = W/2 + clipValue('x') * W, y = H/2 + clipValue('y') * H.
  const toScreen = (x: number, y: number) => ({
    x: (0.5 + x) * width,
    y: (0.5 + y) * height
  })

  const segments: { d: string; hold: boolean; dots: { x: number; y: number }[] }[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    const startPt = toScreen(a.x, a.y)
    const endPt = toScreen(b.x, b.y)

    if (a.easing === 'hold') {
      segments.push({
        d: `M ${startPt.x.toFixed(1)} ${startPt.y.toFixed(1)} L ${endPt.x.toFixed(1)} ${endPt.y.toFixed(1)}`,
        hold: true,
        dots: []
      })
      continue
    }

    const coords: { x: number; y: number }[] = [startPt]
    const dots: { x: number; y: number }[] = []
    for (let s = 1; s < SAMPLES_PER_SEGMENT; s++) {
      const sampleTime = a.time + ((b.time - a.time) * s) / SAMPLES_PER_SEGMENT
      const samplePose = poseAt(clip, sampleTime)
      const pt = toScreen(samplePose.x, samplePose.y)
      coords.push(pt)
      if (s % 3 === 0) dots.push(pt)
    }
    coords.push(endPt)

    const spanPx = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y)
    const d = coords
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ')
    segments.push({ d, hold: false, dots: spanPx >= 28 ? dots : [] })
  }

  const handlePointerDown = (index: number, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const point = points[index]!
    dragRef.current = {
      pointerId: e.pointerId,
      index,
      clipId: clip.id,
      time: point.time,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: point.x,
      originY: point.y,
      moved: false,
      locked,
      key: `motion-path:${clip.id}:${point.time}:${Date.now()}`
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    e.stopPropagation()
    if (drag.locked) return

    const dxPx = e.clientX - drag.startClientX
    const dyPx = e.clientY - drag.startClientY
    if (!drag.moved) {
      if (Math.hypot(dxPx, dyPx) < DRAG_THRESHOLD_PX) return
      drag.moved = true
      setDraggingIndex(drag.index)
    }

    const rect = previewCanvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    let x = drag.originX + dxPx / rect.width
    let y = drag.originY + dyPx / rect.height

    const snapX = Math.abs(x * rect.width) < CENTER_SNAP_PX
    const snapY = Math.abs(y * rect.height) < CENTER_SNAP_PX
    if (snapX) x = 0
    if (snapY) y = 0
    onGuides?.({ x: snapX, y: snapY })

    run(
      'clip.pose',
      { clipId: drag.clipId, time: drag.time, x: clampCoord(x), y: clampCoord(y) },
      { mergeKey: drag.key, label: 'Mover punto de movimiento' }
    )
  }

  const finishDrag = (e: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    e.stopPropagation()
    dragRef.current = null
    setDraggingIndex(null)
    onGuides?.({ x: false, y: false })
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (!cancelled && !drag.moved) {
      seek(clip.start + Math.min(Math.max(0, drag.time), lastVisible))
    }
    e.currentTarget.blur()
  }

  return (
    <div className="motion-path">
      {segments.length > 0 && (
        <svg className="motion-path-svg" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {segments.map((seg, i) => (
            <g key={i}>
              <path d={seg.d} className="motion-path-casing" />
              <path d={seg.d} className={`motion-path-line${seg.hold ? ' is-hold' : ''}`} />
              {seg.dots.map((dot, j) => (
                <circle key={j} cx={dot.x} cy={dot.y} r={1.8} className="motion-path-dot" />
              ))}
            </g>
          ))}
        </svg>
      )}

      {points.map((point, index) => {
        const pos = toScreen(point.x, point.y)
        const isActive = index === activeIndex
        const isDragging = index === draggingIndex
        const label = `Punto ${index + 1} (${formatSeconds(point.time)})`
        return (
          <button
            key={`${index}-${point.time.toFixed(4)}`}
            type="button"
            className={`motion-handle hexagon${isActive ? ' is-active' : ''}${isDragging ? ' is-dragging' : ''}${locked ? ' is-locked' : ''}`}
            style={{ left: pos.x, top: pos.y }}
            aria-label={label}
            title={
              locked
                ? `${label} · Haz clic para ir a este instante`
                : `${label} · Arrastra para mover o haz clic para ir a este instante`
            }
            onPointerDown={(e) => handlePointerDown(index, e)}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => finishDrag(e, false)}
            onPointerCancel={(e) => finishDrag(e, true)}
          >
            <span className="motion-handle-inner hexagon">{index + 1}</span>
          </button>
        )
      })}
    </div>
  )
}
