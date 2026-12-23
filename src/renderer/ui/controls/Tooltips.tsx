import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './controls.css'

const SHOW_DELAY_MS = 450
const SCROLL_COOLDOWN_MS = 100
const MARGIN = 8
const GAP = 8

interface VisibleTip {
  text: string
  anchor: HTMLElement
}

interface TipPosition {
  left: number
  top: number
  placement: 'above' | 'below'
}

function findTitledElement(start: EventTarget | null): HTMLElement | null {
  let node: Element | null = start instanceof Element ? start : null
  while (node) {
    if (node instanceof HTMLElement) {
      const title = node.getAttribute('title')
      if (title && title.trim()) return node
      const saved = node.getAttribute('data-tip-title')
      if (saved && saved.trim()) return node
    }
    node = node.parentElement
  }
  return null
}

function hasAccessibleName(el: HTMLElement): boolean {
  if (el.getAttribute('aria-label')?.trim()) return true
  if (el.getAttribute('aria-labelledby')?.trim()) return true
  if (el.textContent?.trim()) return true
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.labels && el.labels.length > 0) return true
    if (el.placeholder?.trim()) return true
  }
  const img = el.querySelector('img[alt]')
  if (img && img.getAttribute('alt')?.trim()) return true
  return false
}

function takeTitle(el: HTMLElement): string | null {
  const existing = el.getAttribute('data-tip-title')
  const native = el.getAttribute('title')
  if (native !== null) {
    if (!hasAccessibleName(el)) {
      el.setAttribute('aria-label', native)
      el.setAttribute('data-tip-aria', '1')
    }
    el.setAttribute('data-tip-title', native)
    el.removeAttribute('title')
    return native
  }
  return existing
}

function restoreTitle(el: HTMLElement | null) {
  if (!el) return
  const saved = el.getAttribute('data-tip-title')
  if (saved !== null) {
    if (!el.hasAttribute('title')) el.setAttribute('title', saved)
    el.removeAttribute('data-tip-title')
  }
  if (el.hasAttribute('data-tip-aria')) {
    el.removeAttribute('aria-label')
    el.removeAttribute('data-tip-aria')
  }
}

function isRectVisible(rect: DOMRect): boolean {
  return rect.width > 0 || rect.height > 0
}

/**
 * Global native-title interceptor. Mount once in App.tsx.
 * Replaces browser `title` tooltips with Hexcut's own styled tooltip without overhead during scroll.
 */
export function Tooltips() {
  const [tip, setTip] = useState<VisibleTip | null>(null)
  const [pos, setPos] = useState<TipPosition | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const hideRef = useRef<() => void>(() => {})

  useEffect(() => {
    let activeEl: HTMLElement | null = null
    let timer = 0
    let pointerDown = false
    let lastScrollAt = 0

    const clearTimer = () => {
      if (timer) {
        window.clearTimeout(timer)
        timer = 0
      }
    }

    const hide = (restore = true) => {
      clearTimer()
      if (restore && activeEl) {
        restoreTitle(activeEl)
        activeEl = null
      }
      setTip((prev) => (prev ? null : prev))
      setPos(null)
    }

    hideRef.current = () => hide(true)

    const schedule = (el: HTMLElement) => {
      if (activeEl === el) return
      clearTimer()
      if (activeEl) restoreTitle(activeEl)
      activeEl = el
      setTip((prev) => (prev ? null : prev))
      setPos(null)

      const text = takeTitle(el)
      if (!text || !text.trim()) {
        restoreTitle(el)
        activeEl = null
        return
      }

      timer = window.setTimeout(() => {
        timer = 0
        if (pointerDown || activeEl !== el || !el.isConnected) {
          hide(true)
          return
        }
        const rect = el.getBoundingClientRect()
        if (!isRectVisible(rect)) {
          hide(true)
          return
        }
        setTip({ text, anchor: el })
      }, SHOW_DELAY_MS)
    }

    const onPointerOver = (event: PointerEvent) => {
      if (pointerDown || event.buttons !== 0) {
        if (activeEl || timer) hide(true)
        return
      }
      if (performance.now() - lastScrollAt < SCROLL_COOLDOWN_MS) return
      const found = findTitledElement(event.target)
      if (!found) {
        if (activeEl || timer) hide(true)
        return
      }
      schedule(found)
    }

    const onPointerOut = (event: PointerEvent) => {
      if (!activeEl) return
      if (event.relatedTarget === null) {
        hide(true)
        return
      }
      const next = findTitledElement(event.relatedTarget)
      if (next !== activeEl) {
        if (next && !pointerDown && event.buttons === 0 && performance.now() - lastScrollAt >= SCROLL_COOLDOWN_MS) {
          schedule(next)
        } else {
          hide(true)
        }
      }
    }

    const onFocusIn = (event: FocusEvent) => {
      if (pointerDown) return
      const found = findTitledElement(event.target)
      if (!found) {
        if (activeEl || timer) hide(true)
        return
      }
      schedule(found)
    }

    const onFocusOut = (event: FocusEvent) => {
      if (!activeEl) return
      const next = findTitledElement(event.relatedTarget)
      if (next !== activeEl) hide(true)
    }

    const onPointerDown = () => {
      pointerDown = true
      if (activeEl || timer) hide(true)
    }

    const onPointerUp = () => {
      pointerDown = false
    }

    const onScroll = () => {
      lastScrollAt = performance.now()
      if (activeEl || timer) hide(true)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (activeEl || timer)) {
        hide(true)
      }
    }

    const onWindowBlur = () => {
      pointerDown = false
      if (activeEl || timer) hide(true)
    }

    const onResize = () => {
      if (activeEl || timer) hide(true)
    }

    document.addEventListener('pointerover', onPointerOver, true)
    document.addEventListener('pointerout', onPointerOut, true)
    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('focusout', onFocusOut, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerUp, true)
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('resize', onResize)

    return () => {
      clearTimer()
      restoreTitle(activeEl)
      activeEl = null
      document.removeEventListener('pointerover', onPointerOver, true)
      document.removeEventListener('pointerout', onPointerOut, true)
      document.removeEventListener('focusin', onFocusIn, true)
      document.removeEventListener('focusout', onFocusOut, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointercancel', onPointerUp, true)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onWindowBlur)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  // While visible, hide immediately if the anchor element unmounts or becomes hidden.
  useEffect(() => {
    if (!tip) return
    const check = window.setInterval(() => {
      if (!tip.anchor.isConnected || !isRectVisible(tip.anchor.getBoundingClientRect())) {
        hideRef.current()
      }
    }, 150)
    return () => window.clearInterval(check)
  }, [tip])

  useLayoutEffect(() => {
    if (!tip || !boxRef.current) return
    if (!tip.anchor.isConnected) {
      hideRef.current()
      return
    }
    const anchorRect = tip.anchor.getBoundingClientRect()
    const boxRect = boxRef.current.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight

    let placement: 'above' | 'below' = 'above'
    let top = anchorRect.top - boxRect.height - GAP
    if (top < MARGIN) {
      const belowTop = anchorRect.bottom + GAP
      if (belowTop + boxRect.height <= vh - MARGIN || vh - anchorRect.bottom > anchorRect.top) {
        placement = 'below'
        top = belowTop
      }
    }
    top = Math.max(MARGIN, Math.min(top, vh - boxRect.height - MARGIN))

    let left = anchorRect.left + anchorRect.width / 2 - boxRect.width / 2
    left = Math.max(MARGIN, Math.min(left, vw - boxRect.width - MARGIN))

    setPos({ left: Math.round(left), top: Math.round(top), placement })
  }, [tip])

  if (!tip) return null

  return createPortal(
    <div
      ref={boxRef}
      role="tooltip"
      className={`hc-tooltip${pos ? ` is-${pos.placement}` : ''}`}
      style={
        pos
          ? { left: pos.left, top: pos.top }
          : { left: -9999, top: -9999, visibility: 'hidden' }
      }
    >
      {tip.text}
    </div>,
    document.body
  )
}
