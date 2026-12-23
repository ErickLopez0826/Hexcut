import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { bridge } from '../app.ts'

const PEAKS_PER_SEC = 50
const MAX_CANVAS_WIDTH = 4000

const peaksPromiseCache = new Map<string, Promise<Uint8Array | null>>()
const resolvedPeaksCache = new Map<string, Uint8Array | null>()

/** Fetches and caches waveform peaks (50 samples/sec, 0..255) once per file path. */
function loadAudioPeaks(path: string): Promise<Uint8Array | null> {
  const existing = peaksPromiseCache.get(path)
  if (existing) return existing

  const fn = bridge?.audioPeaks ?? window.hexcut?.audioPeaks
  if (!fn) return Promise.resolve(null)

  const pending = Promise.resolve()
    .then(() => fn(path))
    .then((data) => {
      const valid = data && data.length > 0 ? data : null
      resolvedPeaksCache.set(path, valid)
      return valid
    })
    .catch(() => {
      resolvedPeaksCache.set(path, null)
      return null
    })

  peaksPromiseCache.set(path, pending)
  return pending
}

export interface WaveformProps {
  path: string
  sourceIn: number
  speed: number
  duration: number
  widthPx: number
  variant: 'full' | 'bottom'
  muted: boolean
}

/** Draws the visible slice of a clip's audio waveform onto a non-interactive canvas. */
export const Waveform = memo(function Waveform({
  path,
  sourceIn,
  speed,
  duration,
  widthPx,
  variant,
  muted
}: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [peaks, setPeaks] = useState<Uint8Array | null>(() => resolvedPeaksCache.get(path) ?? null)

  useEffect(() => {
    if (resolvedPeaksCache.has(path)) {
      setPeaks(resolvedPeaksCache.get(path) ?? null)
      return
    }
    setPeaks(null)
    let cancelled = false
    void loadAudioPeaks(path).then((data) => {
      if (!cancelled) setPeaks(data)
    })
    return () => {
      cancelled = true
    }
  }, [path])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !peaks || peaks.length === 0) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const canvasW = Math.max(1, Math.min(MAX_CANVAS_WIDTH, Math.round(widthPx * dpr)))
    const cssH = canvas.clientHeight || (variant === 'full' ? 37 : 18)
    const canvasH = Math.max(1, Math.round(cssH * dpr))

    if (canvas.width !== canvasW) canvas.width = canvasW
    if (canvas.height !== canvasH) canvas.height = canvasH

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, canvasW, canvasH)

    const startSample = Math.max(0, sourceIn * PEAKS_PER_SEC)
    const endSample = Math.min(peaks.length, (sourceIn + duration * speed) * PEAKS_PER_SEC)
    const span = endSample - startSample
    if (span <= 0) return

    const stride = widthPx * dpr > MAX_CANVAS_WIDTH ? 1 : Math.max(1, Math.round(2 * dpr))
    const barW = stride > 1 ? Math.max(1, Math.floor(stride * 0.6)) : 1
    const count = Math.max(1, Math.floor(canvasW / stride))
    const lastIdx = peaks.length - 1

    ctx.fillStyle = variant === 'full' ? '#d8beff' : '#9ec2ff'

    for (let i = 0; i < count; i++) {
      const from = Math.min(lastIdx, Math.floor(startSample + (i / count) * span))
      const to = Math.max(from, Math.min(lastIdx, Math.floor(startSample + ((i + 1) / count) * span)))
      let max = 0
      for (let j = from; j <= to; j++) {
        const v = peaks[j]!
        if (v > max) max = v
      }
      if (max === 0) continue

      const amp = max / 255
      const x = i * stride
      if (variant === 'full') {
        const maxH = Math.max(1, canvasH - 4 * dpr)
        const h = Math.max(dpr, amp * maxH)
        ctx.fillRect(x, (canvasH - h) * 0.5, barW, h)
      } else {
        const maxH = Math.max(1, canvasH - 2 * dpr)
        const h = Math.max(dpr, amp * maxH)
        ctx.fillRect(x, canvasH - h, barW, h)
      }
    }
  }, [peaks, sourceIn, speed, duration, widthPx, variant])

  if (!peaks) return null

  return (
    <canvas
      ref={canvasRef}
      className={`tl-waveform ${variant}${muted ? ' muted' : ''}`}
      aria-hidden="true"
    />
  )
})
