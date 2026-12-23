/**
 * Selección con recuadro sobre la línea de tiempo, como en el escritorio de Windows:
 * se arrastra desde un hueco y queda seleccionado todo lo que el recuadro toca.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { actions, useUi } from '../app.ts'

const THRESHOLD = 4
/** A esta distancia del borde la línea de tiempo empieza a desplazarse sola. */
const EDGE = 36
const SPEED = 14

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

interface Session {
  pointerId: number
  /** Origen relativo a la rejilla, para que no se mueva al desplazarse. */
  originX: number
  originY: number
  startX: number
  startY: number
  x: number
  y: number
  before: string[]
  additive: boolean
  active: boolean
  frame: number
}

export function useBoxSelect(
  scrollRef: RefObject<HTMLDivElement | null>,
  gridRef: RefObject<HTMLDivElement | null>,
  onClick: (clientX: number) => void
) {
  const [box, setBox] = useState<Box | null>(null)
  const session = useRef<Session | null>(null)

  const update = useCallback(() => {
    const s = session.current
    const grid = gridRef.current
    const scroll = scrollRef.current
    if (!s?.active || !grid || !scroll) return
    const origin = grid.getBoundingClientRect()
    const view = scroll.getBoundingClientRect()
    const x = Math.min(view.right, Math.max(view.left, s.x))
    const y = Math.min(view.bottom, Math.max(view.top, s.y))
    const left = Math.min(x, s.originX + origin.left)
    const right = Math.max(x, s.originX + origin.left)
    const top = Math.min(y, s.originY + origin.top)
    const bottom = Math.max(y, s.originY + origin.top)
    setBox({ left: left - origin.left, top: top - origin.top, width: right - left, height: bottom - top })

    // El orden del documento es el de la pantalla: primero las capas de arriba, el audio al final.
    const hits = [...grid.querySelectorAll<HTMLElement>('.tl-clip[data-clip-id]:not(.locked)')]
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.left < right && r.right > left && r.top < bottom && r.bottom > top
      })
      .map((el) => el.dataset['clipId']!)
    const next = s.additive ? [...s.before, ...hits.filter((id) => !s.before.includes(id))] : hits
    if (next.join() !== useUi.getState().selection.join()) actions.select(next)
  }, [gridRef, scrollRef])

  const finish = useCallback((restore: boolean) => {
    const s = session.current
    if (!s) return
    cancelAnimationFrame(s.frame)
    session.current = null
    setBox(null)
    if (restore) actions.select(s.before)
  }, [])

  const autoScroll = useCallback(() => {
    const s = session.current
    const scroll = scrollRef.current
    if (!s || !scroll) return
    const view = scroll.getBoundingClientRect()
    const dx = s.x > view.right - EDGE ? SPEED : s.x < view.left + EDGE ? -SPEED : 0
    const dy = s.y > view.bottom - EDGE ? SPEED : s.y < view.top + EDGE ? -SPEED : 0
    if (dx || dy) {
      scroll.scrollBy(dx, dy)
      update()
    }
    s.frame = requestAnimationFrame(autoScroll)
  }, [scrollRef, update])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && session.current?.active) finish(true)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      finish(false)
    }
  }, [finish])

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const grid = gridRef.current
      if (e.button !== 0 || !grid) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      const origin = grid.getBoundingClientRect()
      session.current = {
        pointerId: e.pointerId,
        originX: e.clientX - origin.left,
        originY: e.clientY - origin.top,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        before: useUi.getState().selection,
        additive: e.ctrlKey || e.shiftKey,
        active: false,
        frame: 0
      }
    },
    [gridRef]
  )

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const s = session.current
      if (!s || s.pointerId !== e.pointerId) return
      s.x = e.clientX
      s.y = e.clientY
      if (!s.active) {
        if (Math.hypot(s.x - s.startX, s.y - s.startY) < THRESHOLD) return
        s.active = true
        s.frame = requestAnimationFrame(autoScroll)
      }
      update()
    },
    [autoScroll, update]
  )

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const s = session.current
      if (!s || s.pointerId !== e.pointerId) return
      // Sin arrastre es un clic: se suelta la selección y el cabezal va a ese punto.
      if (!s.active) {
        if (!s.additive) actions.select([])
        onClick(s.startX)
      }
      finish(false)
    },
    [finish, onClick]
  )

  const onPointerCancel = useCallback(() => finish(true), [finish])

  return { box, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel } }
}
