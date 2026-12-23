import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent
} from 'react'
import { createPortal } from 'react-dom'
import { computePopoverLayout, useDismissPopover, type PopoverLayout } from './popover.ts'
import './controls.css'

export interface ColorPickerProps {
  value: string
  onChange: (value: string, mergeKey?: string) => void
  ariaLabel: string
  id?: string
  disabled?: boolean
  title?: string
  className?: string
}

interface Hsv {
  h: number
  s: number
  v: number
}

let gestureCounter = 0

/** 16 curated video-editing colors: neutrals, chroma key greens/blues, subtitles, and vivid accents. */
const VIDEO_PALETTE: readonly { hex: string; name: string }[] = [
  { hex: '#ffffff', name: 'Blanco' },
  { hex: '#d4d8e0', name: 'Gris claro' },
  { hex: '#4b5563', name: 'Gris oscuro' },
  { hex: '#14171d', name: 'Carbón' },
  { hex: '#000000', name: 'Negro' },
  { hex: '#00b140', name: 'Pantalla verde' },
  { hex: '#0047bb', name: 'Pantalla azul' },
  { hex: '#35e0b4', name: 'Turquesa' },
  { hex: '#ef4444', name: 'Rojo' },
  { hex: '#ff6a00', name: 'Naranja' },
  { hex: '#ffd60a', name: 'Amarillo' },
  { hex: '#22c55e', name: 'Verde vivo' },
  { hex: '#00e5ff', name: 'Cian neón' },
  { hex: '#3d7dff', name: 'Azul' },
  { hex: '#8b5cf6', name: 'Violeta' },
  { hex: '#ff2d95', name: 'Rosa neón' }
]

const HEX_6 = /^#[0-9a-fA-F]{6}$/

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

function sanitizeHex(raw: string): string {
  return HEX_6.test(raw) ? raw.toLowerCase() : '#000000'
}

function parseHexInput(raw: string, allowShort: boolean): string | null {
  const clean = raw.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{6}$/.test(clean)) return `#${clean}`
  if (allowShort && /^[0-9a-f]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
  }
  return null
}

function hexToRgb(hex: string): [number, number, number] {
  const safe = sanitizeHex(hex)
  return [
    parseInt(safe.slice(1, 3), 16),
    parseInt(safe.slice(3, 5), 16),
    parseInt(safe.slice(5, 7), 16)
  ]
}

function rgbToHex(r: number, g: number, b: number): string {
  const byte = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')
  return `#${byte(r)}${byte(g)}${byte(b)}`
}

function hexToHsv(hex: string, fallbackHue = 0): Hsv {
  const [r, g, b] = hexToRgb(hex)
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const d = max - min
  let h = fallbackHue
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6)
    else if (max === gn) h = 60 * ((bn - rn) / d + 2)
    else h = 60 * ((rn - gn) / d + 4)
    if (h < 0) h += 360
  }
  const s = max === 0 ? 0 : d / max
  return { h, s, v: max }
}

function hsvToHex({ h, s, v }: Hsv): string {
  const hh = ((h % 360) + 360) % 360
  const c = v * s
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
  const m = v - c
  let r = 0
  let g = 0
  let b = 0
  if (hh < 60) [r, g, b] = [c, x, 0]
  else if (hh < 120) [r, g, b] = [x, c, 0]
  else if (hh < 180) [r, g, b] = [0, c, x]
  else if (hh < 240) [r, g, b] = [0, x, c]
  else if (hh < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255)
}

export function ColorPicker({
  value,
  onChange,
  ariaLabel,
  id,
  disabled = false,
  title,
  className
}: ColorPickerProps) {
  const safeValue = sanitizeHex(value)
  const [open, setOpen] = useState(false)
  const [layout, setLayout] = useState<PopoverLayout | null>(null)
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(safeValue))
  const [draft, setDraft] = useState(safeValue)

  const instanceId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const svRef = useRef<HTMLDivElement>(null)
  const hueRef = useRef<HTMLDivElement>(null)
  const dragModeRef = useRef<'sv' | 'hue' | null>(null)
  const mergeKeyRef = useRef('')
  const hsvRef = useRef(hsv)
  hsvRef.current = hsv

  const nextMergeKey = useCallback(() => {
    const key = `color:${instanceId}:${++gestureCounter}`
    mergeKeyRef.current = key
    return key
  }, [instanceId])

  // Sync internal HSV and hex draft when value changes externally (e.g., undo/redo or clip change).
  useEffect(() => {
    setDraft(safeValue)
    if (hsvToHex(hsvRef.current) !== safeValue) {
      setHsv((prev) => hexToHsv(safeValue, prev.h))
    }
  }, [safeValue])

  const close = useCallback(() => {
    dragModeRef.current = null
    setOpen(false)
    setLayout(null)
  }, [])

  const closeAndFocus = useCallback(() => {
    close()
    triggerRef.current?.focus()
  }, [close])

  useEffect(() => {
    if (disabled && open) close()
  }, [disabled, open, close])

  useDismissPopover(open, triggerRef, popoverRef, close)

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !popoverRef.current) return
    const anchor = triggerRef.current.getBoundingClientRect()
    const { offsetWidth, offsetHeight } = popoverRef.current
    setLayout(
      computePopoverLayout(anchor, offsetWidth, offsetHeight, {
        maxHeight: 360
      })
    )
  }, [open])

  // Close with Escape without propagating to global editor shortcuts.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeAndFocus()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, closeAndFocus])

  const emitHsv = useCallback(
    (next: Hsv, mergeKey: string) => {
      setHsv(next)
      const hex = hsvToHex(next)
      setDraft(hex)
      if (HEX_6.test(hex)) onChange(hex, mergeKey)
    },
    [onChange]
  )

  const updateSvFromClient = useCallback(
    (clientX: number, clientY: number, mergeKey: string) => {
      const box = svRef.current?.getBoundingClientRect()
      if (!box || box.width <= 0 || box.height <= 0) return
      const s = clamp((clientX - box.left) / box.width, 0, 1)
      const v = clamp(1 - (clientY - box.top) / box.height, 0, 1)
      emitHsv({ h: hsvRef.current.h, s, v }, mergeKey)
    },
    [emitHsv]
  )

  const updateHueFromClient = useCallback(
    (clientX: number, mergeKey: string) => {
      const bar = hueRef.current?.getBoundingClientRect()
      if (!bar || bar.width <= 0) return
      const h = clamp((clientX - bar.left) / bar.width, 0, 1) * 360
      emitHsv({ h, s: hsvRef.current.s, v: hsvRef.current.v }, mergeKey)
    },
    [emitHsv]
  )

  const handleSvPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragModeRef.current = 'sv'
    const key = nextMergeKey()
    updateSvFromClient(event.clientX, event.clientY, key)
  }

  const handleSvPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragModeRef.current !== 'sv') return
    updateSvFromClient(event.clientX, event.clientY, mergeKeyRef.current)
  }

  const handleHuePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragModeRef.current = 'hue'
    const key = nextMergeKey()
    updateHueFromClient(event.clientX, key)
  }

  const handleHuePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragModeRef.current !== 'hue') return
    updateHueFromClient(event.clientX, mergeKeyRef.current)
  }

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (dragModeRef.current === null) return
    dragModeRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleSvKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : 0.04
    let { s, v } = hsvRef.current
    if (event.key === 'ArrowLeft') s = clamp(s - step, 0, 1)
    else if (event.key === 'ArrowRight') s = clamp(s + step, 0, 1)
    else if (event.key === 'ArrowUp') v = clamp(v + step, 0, 1)
    else if (event.key === 'ArrowDown') v = clamp(v - step, 0, 1)
    else return
    event.preventDefault()
    event.stopPropagation()
    emitHsv({ h: hsvRef.current.h, s, v }, nextMergeKey())
  }

  const handleHueKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 5
    let h = hsvRef.current.h
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') h = (h - step + 360) % 360
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') h = (h + step) % 360
    else return
    event.preventDefault()
    event.stopPropagation()
    emitHsv({ h, s: hsvRef.current.s, v: hsvRef.current.v }, nextMergeKey())
  }

  const handleSwatchClick = (hex: string) => {
    const key = nextMergeKey()
    const nextHsv = hexToHsv(hex, hsvRef.current.h)
    setHsv(nextHsv)
    setDraft(hex)
    onChange(hex, key)
  }

  const commitDraft = (allowShort: boolean) => {
    const parsed = parseHexInput(draft, allowShort)
    if (parsed) {
      setDraft(parsed)
      setHsv((prev) => hexToHsv(parsed, prev.h))
      if (parsed !== safeValue) onChange(parsed, mergeKeyRef.current || nextMergeKey())
    } else {
      setDraft(safeValue)
    }
  }

  const pureHueHex = hsvToHex({ h: hsv.h, s: 1, v: 1 })

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        title={title}
        className={`hc-color-trigger chamfer${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="hc-color-chip chamfer" style={{ backgroundColor: safeValue }} aria-hidden="true" />
        <span className="hc-color-hex-label">{safeValue}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className={`hc-popover-wrap${layout ? ` is-${layout.placement}` : ''}`}
            style={
              layout
                ? { left: layout.left, top: layout.top, bottom: layout.bottom }
                : { left: -9999, top: -9999, visibility: 'hidden' }
            }
            onKeyDown={(event) => {
              // Prevent editor shortcuts (playhead, delete, split) while interacting inside the picker.
              if (event.key !== 'Tab') event.stopPropagation()
            }}
          >
            <div className="hc-color-panel chamfer" role="dialog" aria-label={ariaLabel}>
              <div
                ref={svRef}
                className="hc-color-sv"
                style={{ backgroundColor: pureHueHex }}
                tabIndex={0}
                role="slider"
                aria-label="Saturación y brillo"
                aria-valuetext={`Saturación ${Math.round(hsv.s * 100)}%, brillo ${Math.round(hsv.v * 100)}%`}
                onPointerDown={handleSvPointerDown}
                onPointerMove={handleSvPointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onKeyDown={handleSvKeyDown}
              >
                <div className="hc-color-sv-white" />
                <div className="hc-color-sv-black" />
                <div
                  className="hc-color-sv-cursor"
                  style={{
                    left: `${hsv.s * 100}%`,
                    top: `${(1 - hsv.v) * 100}%`,
                    backgroundColor: safeValue
                  }}
                />
              </div>

              <div
                ref={hueRef}
                className="hc-color-hue"
                tabIndex={0}
                role="slider"
                aria-label="Tono"
                aria-valuemin={0}
                aria-valuemax={360}
                aria-valuenow={Math.round(hsv.h)}
                onPointerDown={handleHuePointerDown}
                onPointerMove={handleHuePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onKeyDown={handleHueKeyDown}
              >
                <div
                  className="hc-color-hue-thumb hexagon"
                  style={{ left: `${(hsv.h / 360) * 100}%` }}
                />
              </div>

              <div className="hc-color-swatches" role="group" aria-label="Colores rápidos">
                {VIDEO_PALETTE.map((swatch) => {
                  const active = swatch.hex === safeValue
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      className={`hc-color-swatch chamfer${active ? ' is-active' : ''}`}
                      style={{ backgroundColor: swatch.hex }}
                      title={swatch.name}
                      aria-label={swatch.name}
                      aria-pressed={active}
                      onClick={() => handleSwatchClick(swatch.hex)}
                    />
                  )
                })}
              </div>

              <div className="hc-color-input-row">
                <span className="hc-color-preview chamfer" style={{ backgroundColor: safeValue }} aria-hidden="true" />
                <input
                  type="text"
                  className="hc-color-hex-input"
                  aria-label="Código hexadecimal del color"
                  value={draft}
                  maxLength={7}
                  spellCheck={false}
                  autoComplete="off"
                  onFocus={() => {
                    nextMergeKey()
                  }}
                  onChange={(event) => {
                    const next = event.target.value
                    setDraft(next)
                    const parsed = parseHexInput(next, false)
                    if (parsed) {
                      setHsv((prev) => hexToHsv(parsed, prev.h))
                      onChange(parsed, mergeKeyRef.current || nextMergeKey())
                    }
                  }}
                  onBlur={() => commitDraft(true)}
                  onKeyDown={(event) => {
                    event.stopPropagation()
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      commitDraft(true)
                    }
                  }}
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
