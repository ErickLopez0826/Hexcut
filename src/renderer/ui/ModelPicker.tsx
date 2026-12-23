import { Check, ChevronDown } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { EFFORT_LABELS, type AiModel, type AiProvider, type Effort } from '../../shared/models.ts'
import { useUi } from '../app.ts'
import { useChat } from '../chatStore.ts'
import { useModels } from '../modelStore.ts'
import { computePopoverLayout, useDismissPopover, type PopoverLayout } from './controls/popover.ts'
import { Select } from './controls/Select.tsx'
import './models.css'

const PROVIDER_NAMES: Record<AiProvider, string> = {
  claude: 'Claude',
  gemini: 'Gemini'
}

export function ModelPicker() {
  const provider = useUi((s) => s.provider)
  const catalog = useModels((s) => s.catalog)
  const choice = useModels((s) => s.choice[provider])
  const load = useModels((s) => s.load)
  const select = useModels((s) => s.select)
  const disabled = useChat((s) => s.pending) !== null

  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const listboxRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef<Array<HTMLDivElement | null>>([])
  const listboxId = useId()

  // La lista se dibuja sobre toda la ventana: dentro del panel quedaba cortada.
  const popoverRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<PopoverLayout | null>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismissPopover(open, triggerRef, popoverRef, close)

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !listboxRef.current) return setLayout(null)
    const anchor = triggerRef.current.getBoundingClientRect()
    setLayout(computePopoverLayout(anchor, 240, listboxRef.current.scrollHeight, { minWidth: 240, maxHeight: 460 }))
  }, [open])

  useEffect(() => {
    void load()
  }, [load])

  // Close dropdown when switching provider or while a response is pending.
  useEffect(() => {
    setOpen(false)
  }, [provider, disabled])

  // Escape cierra la lista (el clic fuera lo atiende useDismissPopover).
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  // Focus listbox when opened and keep the active option in view.
  useEffect(() => {
    if (!open || !layout) return
    listboxRef.current?.focus({ preventScroll: true })
  }, [open, layout])

  useEffect(() => {
    if (!open) return
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  if (catalog === null) {
    return (
      <div className="model-picker" aria-busy="true">
        <div className="model-state" role="status">
          <span className="model-state-hex hexagon" />
          <span>Buscando modelos…</span>
        </div>
      </div>
    )
  }

  const models: AiModel[] = catalog[provider]
  if (models.length === 0) {
    return (
      <div className="model-picker">
        <div className="model-state model-state-empty" role="status">
          <span className="model-state-hex hexagon" />
          <span>No se encontró el CLI de {PROVIDER_NAMES[provider]}</span>
        </div>
      </div>
    )
  }

  // Sin elección se usa el de mejor relación entre calidad y precio de cada IA.
  const preferred = models.find((m) => m.preferred)
  const selected = models.find((m) => m.id === choice?.model) ?? preferred ?? models[0]!
  const selectedIndex = Math.max(0, models.findIndex((m) => m.id === selected.id))
  const currentEffort =
    choice?.effort && selected.efforts.includes(choice.effort)
      ? choice.effort
      : selected.efforts.includes('medium')
        ? 'medium'
        : selected.efforts[0]

  const openMenu = (initialIndex = selectedIndex) => {
    if (disabled) return
    setActiveIndex(initialIndex)
    setOpen(true)
  }

  const chooseModel = (model: AiModel) => {
    select(provider, { model: model.id })
    setOpen(false)
    triggerRef.current?.focus()
  }

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      openMenu(open ? (activeIndex + 1) % models.length : selectedIndex)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu(open ? (activeIndex - 1 + models.length) % models.length : selectedIndex)
    } else if (event.key === 'Home') {
      event.preventDefault()
      openMenu(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      openMenu(models.length - 1)
    }
  }

  const handleListboxKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((idx) => (idx + 1) % models.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((idx) => (idx - 1 + models.length) % models.length)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActiveIndex(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setActiveIndex(models.length - 1)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const target = models[activeIndex]
      if (target) chooseModel(target)
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  const optionId = (index: number) => `${listboxId}-opt-${index}`

  return (
    <div className={`model-picker ${disabled ? 'is-disabled' : ''}`}>
      <div className="model-row">
      <div className="model-select">
        <button
          ref={triggerRef}
          type="button"
          className={`model-trigger chamfer ${open ? 'is-open' : ''}`}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-label={`Modelo de ${PROVIDER_NAMES[provider]}: ${selected.name}`}
          onClick={() => (open ? setOpen(false) : openMenu(selectedIndex))}
          onKeyDown={handleTriggerKeyDown}
        >
          <span className="model-trigger-name" title={selected.name}>
            {selected.name.replace(/^Gemini /, '')}
          </span>
          <ChevronDown size={13} className="model-chevron" aria-hidden="true" />
        </button>

        {open && createPortal(
          <div
            ref={popoverRef}
            className="model-dropdown-wrap"
            style={layout ? { left: layout.left, top: layout.top, bottom: layout.bottom, width: layout.minWidth } : { left: -9999, top: -9999 }}
          >
            <div
              ref={listboxRef}
              id={listboxId}
              className="model-dropdown chamfer"
              role="listbox"
              tabIndex={-1}
              aria-label={`Modelos de ${PROVIDER_NAMES[provider]}`}
              aria-activedescendant={optionId(activeIndex)}
              onKeyDown={handleListboxKeyDown}
              style={layout ? { maxHeight: layout.maxHeight } : undefined}
            >
              {models.map((model, index) => {
                const isSelected = model.id === selected.id
                const isActive = index === activeIndex
                return (
                  <div
                    key={model.id}
                    ref={(el) => {
                      optionRefs.current[index] = el
                    }}
                    id={optionId(index)}
                    role="option"
                    aria-selected={isSelected}
                    className={`model-option chamfer ${isSelected ? 'is-selected' : ''} ${isActive ? 'is-active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => chooseModel(model)}
                  >
                    <div className="model-option-head">
                      <span className="model-option-name">{model.name}</span>
                      {isSelected && <Check size={13} className="model-option-check" aria-hidden="true" />}
                    </div>
                    {model.note && <div className="model-option-note">{model.note}</div>}
                  </div>
                )
              })}
            </div>
          </div>,
          document.body
        )}
      </div>

      {selected.efforts.length > 0 && currentEffort && (
        <Select
          className="model-effort"
          ariaLabel="Nivel de esfuerzo"
          title="Esfuerzo: cuánto piensa antes de actuar. Más esfuerzo tarda y gasta más."
          disabled={disabled}
          value={currentEffort}
          options={selected.efforts.map((effort) => ({
            value: effort,
            label: `Esfuerzo ${EFFORT_LABELS[effort].toLowerCase()}`
          }))}
          onChange={(effort) => select(provider, { effort: effort as Effort })}
        />
      )}
      </div>
    </div>
  )
}
