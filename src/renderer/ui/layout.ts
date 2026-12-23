import { create } from 'zustand'

export type LayoutArea = 'left' | 'right' | 'timeline'

export interface LayoutSizes {
  left: number
  right: number
  timeline: number
}

export const DEFAULTS: LayoutSizes = {
  left: 300,
  right: 320,
  timeline: 320
}

export const LIMITS: Record<LayoutArea, readonly [number, number]> = {
  left: [220, 620],
  right: [260, 640],
  timeline: [180, 640]
}

const MIN_PREVIEW_WIDTH = 360
const MIN_PREVIEW_HEIGHT = 220
const TOPBAR_HEIGHT = 48
const STORAGE_KEY = 'hexcut.layout.v1'

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.max(min, Math.min(max, value))
}

function viewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 1440, height: 900 }
  return {
    width: Math.max(0, window.innerWidth),
    height: Math.max(0, window.innerHeight)
  }
}

function clampSizes(
  next: LayoutSizes,
  changed?: { left?: boolean; right?: boolean }
): LayoutSizes {
  const { width: vw, height: vh } = viewportSize()

  let left = clamp(Math.round(next.left), LIMITS.left[0], LIMITS.left[1])
  let right = clamp(Math.round(next.right), LIMITS.right[0], LIMITS.right[1])

  const maxSideTotal = Math.max(0, vw - MIN_PREVIEW_WIDTH)
  if (changed?.left && !changed?.right) {
    const maxLeft = Math.min(LIMITS.left[1], Math.max(LIMITS.left[0], maxSideTotal - right))
    left = clamp(left, LIMITS.left[0], maxLeft)
  } else if (changed?.right && !changed?.left) {
    const maxRight = Math.min(LIMITS.right[1], Math.max(LIMITS.right[0], maxSideTotal - left))
    right = clamp(right, LIMITS.right[0], maxRight)
  }

  // Rebalance both panels if total width exceeds available space.
  const overflow = left + right - maxSideTotal
  if (overflow > 0) {
    const leftSlack = Math.max(0, left - LIMITS.left[0])
    const rightSlack = Math.max(0, right - LIMITS.right[0])
    const totalSlack = leftSlack + rightSlack
    if (totalSlack > 0) {
      const cut = Math.min(overflow, totalSlack)
      const leftCut = Math.min(leftSlack, Math.round((cut * leftSlack) / totalSlack))
      const rightCut = Math.min(rightSlack, cut - leftCut)
      left = Math.max(LIMITS.left[0], left - leftCut)
      right = Math.max(LIMITS.right[0], right - rightCut)
    }
  }

  const maxTimelineByViewport = Math.max(
    LIMITS.timeline[0],
    vh - TOPBAR_HEIGHT - MIN_PREVIEW_HEIGHT
  )
  const timeline = clamp(
    Math.round(next.timeline),
    LIMITS.timeline[0],
    Math.min(LIMITS.timeline[1], maxTimelineByViewport)
  )

  return { left, right, timeline }
}

function readStoredLayout(): LayoutSizes {
  if (typeof window === 'undefined') return clampSizes(DEFAULTS)
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return clampSizes(DEFAULTS)
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return clampSizes(DEFAULTS)
    }
    const data = parsed as Record<string, unknown>
    const readNumber = (key: LayoutArea): number => {
      const value = data[key]
      return typeof value === 'number' && Number.isFinite(value) ? value : DEFAULTS[key]
    }
    return clampSizes({
      left: readNumber('left'),
      right: readNumber('right'),
      timeline: readNumber('timeline')
    })
  } catch {
    return clampSizes(DEFAULTS)
  }
}

function writeStoredLayout(sizes: LayoutSizes): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sizes))
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

export interface LayoutState extends LayoutSizes {
  setLayout: (patch: Partial<LayoutSizes>) => void
}

const initial = readStoredLayout()

export const useLayout = create<LayoutState>((set, get) => ({
  ...initial,
  setLayout(patch) {
    const current = get()
    const merged: LayoutSizes = {
      left:
        typeof patch.left === 'number' && Number.isFinite(patch.left) ? patch.left : current.left,
      right:
        typeof patch.right === 'number' && Number.isFinite(patch.right)
          ? patch.right
          : current.right,
      timeline:
        typeof patch.timeline === 'number' && Number.isFinite(patch.timeline)
          ? patch.timeline
          : current.timeline
    }
    const clamped = clampSizes(merged, {
      left: patch.left !== undefined,
      right: patch.right !== undefined
    })
    if (
      clamped.left === current.left &&
      clamped.right === current.right &&
      clamped.timeline === current.timeline
    ) {
      return
    }
    set(clamped)
    writeStoredLayout(clamped)
  }
}))

export const setLayout = (patch: Partial<LayoutSizes>): void => {
  useLayout.getState().setLayout(patch)
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => {
    const { left, right, timeline } = useLayout.getState()
    const clamped = clampSizes({ left, right, timeline })
    if (clamped.left !== left || clamped.right !== right || clamped.timeline !== timeline) {
      useLayout.setState(clamped)
    }
  })
}
