import { useEffect } from 'react'

export interface PopoverLayout {
  left: number
  top?: number
  bottom?: number
  maxHeight: number
  minWidth?: number
  placement: 'bottom' | 'top'
}

/**
 * Computes fixed viewport coordinates for a popover anchored to `anchor`.
 * Opens downward when space allows, flips upward otherwise, and never leaves the window.
 */
export function computePopoverLayout(
  anchor: DOMRect,
  contentWidth: number,
  contentHeight: number,
  options: { gap?: number; margin?: number; maxHeight?: number; minWidth?: number } = {}
): PopoverLayout {
  const gap = options.gap ?? 4
  const margin = options.margin ?? 8
  const capHeight = options.maxHeight ?? 280
  const vw = window.innerWidth
  const vh = window.innerHeight

  const spaceBelow = Math.max(0, vh - anchor.bottom - margin - gap)
  const spaceAbove = Math.max(0, anchor.top - margin - gap)
  const desiredHeight = Math.min(contentHeight, capHeight)

  const openUp = spaceBelow < desiredHeight && spaceAbove > spaceBelow
  const placement: 'bottom' | 'top' = openUp ? 'top' : 'bottom'
  const availableHeight = openUp ? spaceAbove : spaceBelow
  const maxHeight = Math.max(64, Math.min(capHeight, availableHeight))

  const maxAllowedWidth = Math.max(80, vw - margin * 2)
  const width = Math.min(Math.max(contentWidth, options.minWidth ?? 0), maxAllowedWidth)

  let left = anchor.left
  if (left + width > vw - margin) {
    left = anchor.right - width
  }
  left = Math.max(margin, Math.min(left, vw - margin - width))

  const minWidth = options.minWidth ? Math.min(Math.round(options.minWidth), maxAllowedWidth) : undefined

  if (openUp) {
    const bottom = Math.max(margin, vh - anchor.top + gap)
    return {
      left: Math.round(left),
      bottom: Math.round(bottom),
      maxHeight: Math.floor(maxHeight),
      minWidth,
      placement
    }
  }

  const clampedHeight = Math.min(desiredHeight, maxHeight)
  const top = Math.max(margin, Math.min(anchor.bottom + gap, vh - margin - clampedHeight))
  return {
    left: Math.round(left),
    top: Math.round(top),
    maxHeight: Math.floor(maxHeight),
    minWidth,
    placement
  }
}

/** Closes a popover on outside click, container scroll, window resize, or window blur. */
export function useDismissPopover(
  open: boolean,
  triggerRef: { readonly current: HTMLElement | null },
  popoverRef: { readonly current: HTMLElement | null },
  onClose: () => void
) {
  useEffect(() => {
    if (!open) return

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (popoverRef.current?.contains(target)) return
      if (triggerRef.current?.contains(target)) return
      const trigger = triggerRef.current
      if (trigger instanceof HTMLButtonElement && trigger.labels) {
        for (const label of Array.from(trigger.labels)) {
          if (label.contains(target)) return
        }
      }
      onClose()
    }

    const onScroll = (event: Event) => {
      const target = event.target as Node | null
      if (!target) return
      if (popoverRef.current?.contains(target)) return
      if (target === document || (triggerRef.current && target.contains(triggerRef.current))) {
        onClose()
      }
    }

    const onResize = () => onClose()
    const onBlur = () => onClose()

    window.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('blur', onBlur)
    }
  }, [open, triggerRef, popoverRef, onClose])
}
