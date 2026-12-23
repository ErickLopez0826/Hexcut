import { Check, ChevronDown } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { computePopoverLayout, useDismissPopover, type PopoverLayout } from './popover.ts'
import './controls.css'

export interface SelectOption {
  value: string
  label: string
  hint?: string
  icon?: ReactNode
  style?: CSSProperties
}

export interface SelectProps {
  value: string
  onChange: (value: string) => void
  options: readonly SelectOption[]
  ariaLabel: string
  disabled?: boolean
  title?: string
  id?: string
  className?: string
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function Select({
  value,
  onChange,
  options,
  ariaLabel,
  disabled = false,
  title,
  id,
  className
}: SelectProps) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [layout, setLayout] = useState<PopoverLayout | null>(null)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const listboxRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef<Array<HTMLDivElement | null>>([])
  const typeaheadRef = useRef<{ query: string; timer: number }>({ query: '', timer: 0 })
  const activeIndexRef = useRef(activeIndex)
  activeIndexRef.current = activeIndex

  const listboxId = useId()
  const optionId = (index: number) => `${listboxId}-opt-${index}`

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  )
  const selected = options.find((o) => o.value === value) ?? options[0]

  const close = useCallback(() => {
    setOpen(false)
    setLayout(null)
  }, [])

  const closeAndFocus = useCallback(() => {
    close()
    triggerRef.current?.focus()
  }, [close])

  const openMenu = useCallback(
    (initialIndex: number) => {
      if (disabled || options.length === 0) return
      const clamped = Math.max(0, Math.min(options.length - 1, initialIndex))
      setActiveIndex(clamped)
      setOpen(true)
    },
    [disabled, options.length]
  )

  const commit = useCallback(
    (option: SelectOption | undefined) => {
      if (!option) return
      if (option.value !== value) onChange(option.value)
      closeAndFocus()
    },
    [value, onChange, closeAndFocus]
  )

  useEffect(() => {
    if (disabled && open) close()
  }, [disabled, open, close])

  useEffect(() => {
    return () => window.clearTimeout(typeaheadRef.current.timer)
  }, [])

  useDismissPopover(open, triggerRef, popoverRef, close)

  // Compute portal position whenever the menu opens or option count changes.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !popoverRef.current || !listboxRef.current) return
    const anchor = triggerRef.current.getBoundingClientRect()
    const list = listboxRef.current
    const contentWidth = Math.max(popoverRef.current.offsetWidth, anchor.width)
    const contentHeight = list.scrollHeight + 2
    setLayout(
      computePopoverLayout(anchor, contentWidth, contentHeight, {
        minWidth: anchor.width,
        maxHeight: 280
      })
    )
  }, [open, options.length])

  // Keep active option visible inside the scrollable listbox.
  useEffect(() => {
    if (!open || !layout) return
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [open, layout, activeIndex])

  // Full keyboard control while open; stopPropagation blocks app shortcuts (playhead, delete, etc.).
  useEffect(() => {
    if (!open) return

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const len = options.length
      if (len === 0) return

      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeAndFocus()
        return
      }

      if (event.key === 'Tab') {
        event.stopPropagation()
        close()
        return
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((i) => (i + 1) % len)
        return
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((i) => (i - 1 + len) % len)
        return
      }

      if (event.key === 'Home') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex(0)
        return
      }

      if (event.key === 'End') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex(len - 1)
        return
      }

      if (event.key === 'PageDown') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((i) => Math.min(len - 1, i + 6))
        return
      }

      if (event.key === 'PageUp') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((i) => Math.max(0, i - 6))
        return
      }

      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        commit(options[activeIndexRef.current])
        return
      }

      if (event.key === ' ' && !typeaheadRef.current.query) {
        event.preventDefault()
        event.stopPropagation()
        commit(options[activeIndexRef.current])
        return
      }

      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
        event.stopPropagation()
        const state = typeaheadRef.current
        const char = normalize(event.key)
        window.clearTimeout(state.timer)
        const repeated = state.query.length === 1 && state.query === char
        const nextQuery = repeated ? char : state.query + char
        state.query = nextQuery
        state.timer = window.setTimeout(() => {
          state.query = ''
        }, 550)

        const start = repeated ? (activeIndexRef.current + 1) % len : activeIndexRef.current
        let match = -1
        for (let offset = 0; offset < len; offset++) {
          const idx = (start + offset) % len
          if (normalize(options[idx]!.label).startsWith(nextQuery)) {
            match = idx
            break
          }
        }
        if (match === -1) {
          for (let offset = 0; offset < len; offset++) {
            const idx = (start + offset) % len
            if (normalize(options[idx]!.label).includes(nextQuery)) {
              match = idx
              break
            }
          }
        }
        if (match !== -1) setActiveIndex(match)
        return
      }

      // Block navigation/editing keys (ArrowLeft, ArrowRight, Delete, Backspace, etc.) from reaching editor shortcuts.
      event.stopPropagation()
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, options, close, closeAndFocus, commit])

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || open) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      openMenu(selectedIndex)
    } else if (event.key === 'Home') {
      event.preventDefault()
      event.stopPropagation()
      openMenu(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      openMenu(options.length - 1)
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && options[activeIndex] ? optionId(activeIndex) : undefined}
        disabled={disabled}
        title={title}
        className={`hc-select chamfer${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
        onClick={() => (open ? close() : openMenu(selectedIndex))}
        onKeyDown={handleTriggerKeyDown}
      >
        {selected?.icon && (
          <span className="hc-select-icon" aria-hidden="true">
            {selected.icon}
          </span>
        )}
        <span className="hc-select-value" style={selected?.style}>
          {selected?.label ?? ''}
        </span>
        <ChevronDown size={13} className="hc-select-chevron" aria-hidden="true" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className={`hc-popover-wrap${layout ? ` is-${layout.placement}` : ''}`}
            style={
              layout
                ? {
                    left: layout.left,
                    top: layout.top,
                    bottom: layout.bottom,
                    minWidth: layout.minWidth,
                    maxWidth: 'calc(100vw - 16px)'
                  }
                : {
                    left: -9999,
                    top: -9999,
                    visibility: 'hidden',
                    maxWidth: 'calc(100vw - 16px)'
                  }
            }
          >
            <div
              ref={listboxRef}
              id={listboxId}
              className="hc-select-list chamfer"
              role="listbox"
              tabIndex={-1}
              aria-label={ariaLabel}
              style={layout ? { maxHeight: layout.maxHeight } : undefined}
            >
              {options.map((option, index) => {
                const isSelected = option.value === value
                const isActive = index === activeIndex
                return (
                  <div
                    key={option.value}
                    ref={(el) => {
                      optionRefs.current[index] = el
                    }}
                    id={optionId(index)}
                    role="option"
                    aria-selected={isSelected}
                    className={`hc-select-option chamfer${isSelected ? ' is-selected' : ''}${isActive ? ' is-active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commit(option)}
                  >
                    {option.icon && (
                      <span className="hc-select-icon" aria-hidden="true">
                        {option.icon}
                      </span>
                    )}
                    <span className="hc-select-copy">
                      <span className="hc-select-opt-label" style={option.style}>
                        {option.label}
                      </span>
                      {option.hint && <span className="hc-select-opt-hint">{option.hint}</span>}
                    </span>
                    {isSelected && <Check size={13} className="hc-select-check" aria-hidden="true" />}
                  </div>
                )
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
