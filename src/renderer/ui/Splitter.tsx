import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { DEFAULTS, LIMITS, setLayout, useLayout, type LayoutArea } from './layout.ts'
import './splitter.css'

export interface SplitterProps {
  area: LayoutArea
}

const LABELS: Record<LayoutArea, string> = {
  left: 'Redimensionar panel izquierdo',
  right: 'Redimensionar panel derecho',
  timeline: 'Redimensionar línea de tiempo'
}

interface DragState {
  pointerId: number
  startPos: number
  startSize: number
}

export function Splitter({ area }: SplitterProps) {
  const value = useLayout((s) => s[area])
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<DragState | null>(null)

  const isTimeline = area === 'timeline'
  const [min, max] = LIMITS[area]

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      pointerId: e.pointerId,
      startPos: isTimeline ? e.clientY : e.clientX,
      startSize: useLayout.getState()[area]
    }
    setDragging(true)
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const pos = isTimeline ? e.clientY : e.clientX
    const delta = pos - drag.startPos
    const signedDelta = area === 'left' ? delta : -delta
    setLayout({ [area]: drag.startSize + signedDelta })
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

  const handleDoubleClick = () => {
    setLayout({ [area]: DEFAULTS[area] })
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 12
    const current = useLayout.getState()[area]
    let next: number | null = null

    if (isTimeline) {
      if (e.key === 'ArrowUp') next = current + step
      else if (e.key === 'ArrowDown') next = current - step
    } else if (area === 'left') {
      if (e.key === 'ArrowRight') next = current + step
      else if (e.key === 'ArrowLeft') next = current - step
    } else {
      if (e.key === 'ArrowLeft') next = current + step
      else if (e.key === 'ArrowRight') next = current - step
    }

    if (e.key === 'Home') next = min
    else if (e.key === 'End') next = max
    else if (e.key === 'Enter' || e.key === '0') next = DEFAULTS[area]

    if (next === null) return
    e.preventDefault()
    setLayout({ [area]: next })
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={LABELS[area]}
      aria-orientation={isTimeline ? 'horizontal' : 'vertical'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      className={`splitter splitter-${area}${dragging ? ' dragging' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
    >
      <span className="splitter-line" aria-hidden="true" />
      <span className="splitter-hex" aria-hidden="true" />
    </div>
  )
}
