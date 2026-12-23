import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Film,
  Palette,
  Search,
  Sparkles,
  Star,
  Type,
  Volume2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ENTRANCES, LOOPS, type AnimationInfo } from '../../core/catalog/animations.ts'
import { EFFECT_CATALOG, effectName, type EffectInfo } from '../../core/catalog/effects.ts'
import { FILTER_CATALOG, filterRecipe, type FilterRecipe } from '../../core/catalog/filters.ts'
import { TEXT_PRESETS, type TextPreset } from '../../core/catalog/text.ts'
import { TRANSITION_CATALOG, type TransitionInfo } from '../../core/catalog/transitions.ts'
import { type Clip, type TextStyle } from '../../core/model.ts'
import {
  actions, primaryClip,
  currentTime,
  run,
  setUi,
  toast,
  useProject,
  useUi,
  type UiState
} from '../app.ts'
import {
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  drawEffect,
  drawFilter,
  drawTransition,
  prepareTransition
} from '../previews.ts'
import effectSheet from '../assets/effects.webp'
import thumbs from '../assets/thumbs.json'
import transitionSheet from '../assets/transitions.webp'
import './library.css'
import { Select, type SelectOption } from './controls/Select.tsx'
import { MediaTab } from './MediaTab.tsx'
import { SoundsTab } from './SoundsTab.tsx'
import { SubtitleOptions } from './SubtitleOptions.tsx'

const TABS: { id: UiState['leftTab']; label: string; tip: string; icon: typeof Film }[] = [
  { id: 'media', label: 'Medios', tip: 'Videos, imágenes y audios importados', icon: Film },
  { id: 'text', label: 'Texto', tip: 'Estilos de texto, subtítulos y animaciones', icon: Type },
  { id: 'transitions', label: 'Transiciones', tip: 'Cambios visuales al inicio del clip', icon: ArrowLeftRight },
  { id: 'filters', label: 'Filtros', tip: 'Ajustes de color y estilo visual', icon: Palette },
  { id: 'effects', label: 'Efectos', tip: 'Efectos visuales apilables sobre el clip', icon: Sparkles },
  { id: 'sounds', label: 'Sonidos', tip: 'Efectos de sonido: escúchalos y arrástralos a la línea de tiempo', icon: Volume2 }
]

const BATCH_SIZE = 60
const MAX_EFFECTS = 8
const FAVORITES_KEY = 'hexcut:library:favorites'
const CAT_ALL = '__all__'

type FavoriteBucket = 'text' | 'transitions' | 'filters' | 'effects'
type FavoritesStore = Record<FavoriteBucket, string[]>

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function readFavorites(): FavoritesStore {
  const empty: FavoritesStore = { text: [], transitions: [], filters: [], effects: [] }
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<FavoritesStore>
    return {
      text: Array.isArray(parsed.text) ? parsed.text : [],
      transitions: Array.isArray(parsed.transitions) ? parsed.transitions : [],
      filters: Array.isArray(parsed.filters) ? parsed.filters : [],
      effects: Array.isArray(parsed.effects) ? parsed.effects : []
    }
  } catch {
    return empty
  }
}

function writeFavorites(store: FavoritesStore): void {
  try {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(store))
  } catch {
    // Ignore storage quota or privacy restrictions.
  }
}

function useFavorites(bucket: FavoriteBucket) {
  const [ids, setIds] = useState<string[]>(() => readFavorites()[bucket])
  const set = useMemo(() => new Set(ids), [ids])

  const toggle = useCallback(
    (id: string) => {
      setIds((prev) => {
        const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        const store = readFavorites()
        store[bucket] = next
        writeFavorites(store)
        return next
      })
    },
    [bucket]
  )

  return { set, toggle, count: ids.length }
}

// Shared IntersectionObserver for lazy-drawing visible thumbnails.
const visibilityListeners = new WeakMap<Element, (visible: boolean) => void>()
let sharedVisibilityObserver: IntersectionObserver | null = null

function getVisibilityObserver(): IntersectionObserver {
  if (!sharedVisibilityObserver) {
    sharedVisibilityObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const listener = visibilityListeners.get(entry.target)
          if (listener) listener(entry.isIntersecting)
        }
      },
      { rootMargin: '120px 0px' }
    )
  }
  return sharedVisibilityObserver
}

function useVisibleOnce<T extends Element>() {
  const ref = useRef<T>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el || visible) return
    const observer = getVisibilityObserver()
    visibilityListeners.set(el, (isIntersecting) => {
      if (isIntersecting) {
        setVisible(true)
        observer.unobserve(el)
        visibilityListeners.delete(el)
      }
    })
    observer.observe(el)
    return () => {
      observer.unobserve(el)
      visibilityListeners.delete(el)
    }
  }, [visible])

  return { ref, visible }
}

function useBatchedSlice<T>(items: T[], resetKey: string) {
  const [limit, setLimit] = useState(BATCH_SIZE)
  const sentinelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setLimit(BATCH_SIZE)
  }, [resetKey])

  useEffect(() => {
    const el = sentinelRef.current
    if (!el || limit >= items.length) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((prev) => Math.min(items.length, prev + BATCH_SIZE))
        }
      },
      { rootMargin: '200px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [limit, items.length])

  const visibleItems = useMemo(() => items.slice(0, limit), [items, limit])
  const hasMore = limit < items.length
  return { visibleItems, hasMore, sentinelRef }
}

function buildCategoryOptions<T extends { id: string; category: string }>(
  items: readonly T[],
  onlyFavorites: boolean,
  favorites: Set<string>
): SelectOption[] {
  const counts = new Map<string, number>()
  const order: string[] = []
  let scopeTotal = 0

  for (const item of items) {
    if (!counts.has(item.category)) {
      counts.set(item.category, 0)
      order.push(item.category)
    }
    if (onlyFavorites && !favorites.has(item.id)) continue
    scopeTotal++
    counts.set(item.category, (counts.get(item.category) ?? 0) + 1)
  }

  return [
    { value: CAT_ALL, label: 'Todas las categorías', hint: String(scopeTotal) },
    ...order.map((cat) => ({
      value: cat,
      label: cat,
      hint: String(counts.get(cat) ?? 0)
    }))
  ]
}

function filterCatalog<T extends { id: string; name: string; category: string }>(
  items: T[],
  query: string,
  category: string,
  onlyFavorites: boolean,
  favorites: Set<string>
): T[] {
  const needle = normalizeText(query.trim())
  return items.filter((item) => {
    if (onlyFavorites && !favorites.has(item.id)) return false
    if (category !== CAT_ALL && item.category !== category) return false
    if (!needle) return true
    return (
      normalizeText(item.name).includes(needle) ||
      normalizeText(item.category).includes(needle)
    )
  })
}

function CatalogControls({
  query,
  onQueryChange,
  placeholder,
  categoryOptions,
  category,
  onCategoryChange,
  onlyFavorites,
  onToggleFavorites,
  favCount,
  shownCount,
  totalCount,
  noun
}: {
  query: string
  onQueryChange: (value: string) => void
  placeholder: string
  categoryOptions: readonly SelectOption[]
  category: string
  onCategoryChange: (value: string) => void
  onlyFavorites?: boolean
  onToggleFavorites?: () => void
  favCount?: number
  shownCount: number
  totalCount: number
  noun: string
}) {
  const favTitle = onlyFavorites
    ? 'Mostrando solo favoritos — pulsa para ver todo'
    : favCount && favCount > 0
      ? `Mostrar solo favoritos (${favCount})`
      : 'Mostrar solo favoritos'

  return (
    <div className="lib-controls">
      <div className="lib-search-row">
        <div className="lib-search-wrap">
          <Search size={14} className="lib-search-icon" aria-hidden="true" />
          <input
            type="text"
            className="lib-search-input"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            title="Buscar por nombre o categoría (ignora mayúsculas y tildes)"
          />
          {query && (
            <button
              type="button"
              className="btn ghost icon lib-search-clear"
              onClick={() => onQueryChange('')}
              title="Limpiar búsqueda"
              aria-label="Limpiar búsqueda"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {onToggleFavorites && (
          <button
            type="button"
            className={`lib-fav-filter chamfer ${onlyFavorites ? 'active' : ''}`}
            aria-pressed={Boolean(onlyFavorites)}
            aria-label="Solo favoritos"
            title={favTitle}
            onClick={onToggleFavorites}
          >
            <Star size={14} fill={onlyFavorites ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        )}
      </div>

      <Select
        value={category}
        onChange={onCategoryChange}
        options={categoryOptions}
        ariaLabel={`Categoría de ${noun}`}
        title={`Filtrar ${noun} por categoría`}
        className="lib-category-select"
      />

      <div className="lib-count-bar">
        <span>
          {shownCount === totalCount
            ? `${totalCount} ${noun}`
            : `${shownCount} de ${totalCount} ${noun}`}
        </span>
      </div>
    </div>
  )
}

function CatalogEmpty({
  noun,
  feminine = false,
  query,
  category,
  onlyFavorites,
  favCount,
  onReset
}: {
  noun: string
  feminine?: boolean
  query: string
  category: string
  onlyFavorites: boolean
  favCount: number
  onReset: () => void
}) {
  const trimmed = query.trim()
  const hasQuery = trimmed.length > 0
  const hasCategory = category !== CAT_ALL
  const favLabel = feminine ? `${noun} favoritas` : `${noun} favoritos`

  let message: string
  if (onlyFavorites && favCount === 0) {
    message = `Aún no tienes ${favLabel}. Pulsa la estrella en cualquiera para ${feminine ? 'guardarla' : 'guardarlo'}.`
  } else if (onlyFavorites && hasCategory && hasQuery) {
    message = `No hay ${favLabel} en «${category}» que coincidan con «${trimmed}».`
  } else if (onlyFavorites && hasCategory) {
    message = `No tienes ${favLabel} en «${category}».`
  } else if (onlyFavorites && hasQuery) {
    message = `No hay ${favLabel} que coincidan con «${trimmed}».`
  } else if (hasCategory && hasQuery) {
    message = `No hay ${noun} en «${category}» que coincidan con «${trimmed}».`
  } else if (hasQuery) {
    message = `No se encontraron ${noun} para «${trimmed}».`
  } else if (hasCategory) {
    message = `No hay ${noun} en «${category}».`
  } else {
    message = `No hay ${noun} disponibles.`
  }

  return (
    <div className="lib-empty">
      <span>{message}</span>
      <button
        type="button"
        className="btn lib-empty-btn"
        title="Quitar los filtros activos y mostrar todo"
        onClick={onReset}
      >
        Ver todo
      </button>
    </div>
  )
}

function FavoriteButton({
  active,
  name,
  onToggle
}: {
  active: boolean
  name: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      className={`lib-fav-btn hexagon ${active ? 'active' : ''}`}
      title={active ? `Quitar "${name}" de favoritos` : `Guardar "${name}" en favoritos`}
      aria-label={active ? `Quitar ${name} de favoritos` : `Guardar ${name} en favoritos`}
      aria-pressed={active}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      <Star size={12} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}

/* ---------- Text & animations tab ---------- */

function buildTextPreviewStyle(style: Partial<TextStyle>): {
  boxStyle: CSSProperties
  textStyle: CSSProperties
} {
  const fontSize = Math.round(Math.max(11, Math.min(22, (style.fontSize ?? 80) * 0.165)))
  const letterSpacing = style.letterSpacing ? `${(style.letterSpacing * 0.14).toFixed(2)}px` : undefined
  const hasGradient = Boolean(style.color2)
  const color = style.color ?? '#ffffff'

  const shadows: string[] = []
  const filters: string[] = []

  if (style.glow) {
    if (hasGradient) {
      filters.push(`drop-shadow(0 0 4px ${style.glow})`, `drop-shadow(0 0 9px ${style.glow})`)
    } else {
      shadows.push(`0 0 6px ${style.glow}`, `0 0 14px ${style.glow}`)
    }
  }

  if (style.shadow) {
    const shadowColor = style.shadowColor ?? '#000000'
    if (hasGradient) {
      filters.push(`drop-shadow(0 2px 3px ${shadowColor})`)
    } else {
      shadows.push(`0 2px 4px ${shadowColor}`)
    }
  }

  const textStyle: CSSProperties = {
    fontFamily: style.fontFamily ? `'${style.fontFamily}', sans-serif` : undefined,
    fontSize: `${fontSize}px`,
    fontWeight: style.bold ? 700 : 400,
    fontStyle: style.italic ? 'italic' : 'normal',
    textTransform: style.uppercase ? 'uppercase' : 'none',
    letterSpacing,
    lineHeight: 1.12,
    ...(hasGradient
      ? {
          backgroundImage: `linear-gradient(180deg, ${color}, ${style.color2})`,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          color: 'transparent',
          WebkitTextFillColor: 'transparent'
        }
      : { color }),
    ...(style.outline
      ? {
          WebkitTextStroke: `${Math.max(1, Math.min(3, (style.outlineWidth ?? 6) * 0.22)).toFixed(1)}px ${style.outline}`,
          paintOrder: 'stroke fill'
        }
      : {}),
    ...(shadows.length ? { textShadow: shadows.join(', ') } : {}),
    ...(filters.length ? { filter: filters.join(' ') } : {})
  }

  const boxStyle: CSSProperties = style.background
    ? {
        backgroundColor: style.background,
        padding: '3px 7px',
        borderRadius: '2px'
      }
    : {}

  return { boxStyle, textStyle }
}

function TextPresetCard({
  preset,
  favorite,
  onToggleFavorite,
  onSelect
}: {
  preset: TextPreset
  favorite: boolean
  onToggleFavorite: () => void
  onSelect: () => void
}) {
  const { boxStyle, textStyle } = useMemo(() => buildTextPreviewStyle(preset.style), [preset.style])

  return (
    <div
      role="button"
      tabIndex={0}
      className="lib-card text-card chamfer"
      title={`Añadir estilo "${preset.name}" en la posición actual del cabezal`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
    >
      <div className="text-preview">
        <span className="text-preview-box" style={boxStyle}>
          <span className="text-preview-sample" style={textStyle}>
            {preset.sample}
          </span>
        </span>
        {preset.animation && (
          <span className="lib-anim-dot hexagon" title="Incluye animación automática" />
        )}
        <FavoriteButton active={favorite} name={preset.name} onToggle={onToggleFavorite} />
      </div>
      <span className="lib-card-name">{preset.name}</span>
    </div>
  )
}

type AnimSlot = 'in' | 'out' | 'loop'

function AnimationsSection({
  selectedClip,
  selection
}: {
  selectedClip: Clip | undefined
  selection: string[]
}) {
  const [open, setOpen] = useState(true)
  const [slot, setSlot] = useState<AnimSlot>('in')

  const isTextClip = selectedClip?.kind === 'text'
  const anim = selectedClip?.animation ?? null
  const activeId = slot === 'in' ? anim?.in ?? null : slot === 'out' ? anim?.out ?? null : anim?.loop ?? null
  const duration = anim?.duration ?? 0.6

  const options: AnimationInfo[] = useMemo(() => {
    const source = slot === 'loop' ? LOOPS : ENTRANCES
    return source.filter((item) => !item.textOnly || isTextClip)
  }, [slot, isTextClip])

  const applySlot = (id: string | null) => {
    if (!selection.length || !selectedClip) {
      toast('Selecciona un clip primero')
      return
    }
    run('clip.update', { clipIds: selection, animation: { [slot]: id } })
  }

  const updateDuration = (value: number) => {
    if (!selection.length || !selectedClip) return
    run(
      'clip.update',
      { clipIds: selection, animation: { duration: value } },
      { mergeKey: 'animDuration' }
    )
  }

  const activeCount = (anim?.in ? 1 : 0) + (anim?.out ? 1 : 0) + (anim?.loop ? 1 : 0)

  return (
    <section className="lib-anim-panel chamfer" aria-label="Animaciones del clip">
      <button
        type="button"
        className="lib-anim-header"
        onClick={() => setOpen((v) => !v)}
        title="Mostrar u ocultar las animaciones de entrada, salida y bucle para el clip seleccionado"
        aria-expanded={open}
      >
        <span className="lib-anim-title">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>Animaciones</span>
        </span>
        <span className="lib-anim-summary">
          {!selectedClip
            ? 'Sin clip'
            : activeCount > 0
              ? `${activeCount} activa${activeCount > 1 ? 's' : ''}`
              : 'Ninguna'}
        </span>
      </button>

      {open && (
        <div className="lib-anim-body">
          <div className="lib-slot-tabs" role="tablist" aria-label="Tipo de animación">
            {(
              [
                ['in', 'Entrada', 'Cómo aparece el clip al empezar', Boolean(anim?.in)],
                ['out', 'Salida', 'Cómo desaparece el clip al terminar', Boolean(anim?.out)],
                ['loop', 'Bucle', 'Movimiento continuo mientras dura el clip', Boolean(anim?.loop)]
              ] as const
            ).map(([id, label, tip, hasValue]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={slot === id}
                className={`btn ghost lib-slot-btn ${slot === id ? 'active' : ''}`}
                title={tip}
                onClick={() => setSlot(id)}
              >
                <span>{label}</span>
                {hasValue && <span className="lib-slot-dot hexagon" aria-hidden="true" />}
              </button>
            ))}
          </div>

          <div className="lib-anim-grid">
            <button
              type="button"
              className={`lib-anim-btn chamfer ${activeId === null && selectedClip ? 'active' : ''}`}
              title={`Quitar animación de ${slot === 'in' ? 'entrada' : slot === 'out' ? 'salida' : 'bucle'}`}
              onClick={() => applySlot(null)}
            >
              <span className="lib-anim-stage">
                <span className="lib-anim-glyph anim-demo-none">—</span>
              </span>
              <span className="lib-anim-label">Ninguna</span>
            </button>

            {options.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`lib-anim-btn chamfer ${activeId === item.id ? 'active' : ''}`}
                title={`Aplicar animación "${item.name}" como ${slot === 'in' ? 'entrada' : slot === 'out' ? 'salida' : 'bucle'} al clip seleccionado`}
                onClick={() => applySlot(item.id)}
              >
                <span className="lib-anim-stage">
                  <span className={`lib-anim-glyph anim-demo-${item.id}`}>
                    {item.id === 'typewriter' || item.id === 'words' ? 'Abc' : 'Aa'}
                  </span>
                </span>
                <span className="lib-anim-label">{item.name}</span>
              </button>
            ))}
          </div>

          <div
            className="lib-slider-row"
            title="Duración de la animación de entrada y salida en segundos"
          >
            <label htmlFor="lib-anim-duration">Duración</label>
            <input
              id="lib-anim-duration"
              type="range"
              min={0.1}
              max={3}
              step={0.05}
              disabled={!selectedClip || activeCount === 0}
              value={Math.min(3, Math.max(0.1, duration))}
              onChange={(e) => updateDuration(Number(e.target.value))}
            />
            <output>{duration.toFixed(2)} s</output>
          </div>
        </div>
      )}
    </section>
  )
}

function TextTab() {
  const project = useProject()
  const selection = useUi((s) => s.selection)
  const selectedClip = primaryClip(project, selection)

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState(CAT_ALL)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const favorites = useFavorites('text')

  const categoryOptions = useMemo(
    () => buildCategoryOptions(TEXT_PRESETS, onlyFavorites, favorites.set),
    [onlyFavorites, favorites.set]
  )
  const filtered = useMemo(
    () => filterCatalog(TEXT_PRESETS, query, category, onlyFavorites, favorites.set),
    [query, category, onlyFavorites, favorites.set]
  )
  const { visibleItems, hasMore, sentinelRef } = useBatchedSlice(
    filtered,
    `${category}|${onlyFavorites ? 1 : 0}|${query}`
  )

  const resetFilters = () => {
    setQuery('')
    setCategory(CAT_ALL)
    setOnlyFavorites(false)
  }

  const addPreset = (preset: TextPreset) => {
    const params: Record<string, unknown> = {
      content: preset.sample,
      start: currentTime(),
      duration: 3,
      style: preset.style
    }
    if (preset.y !== undefined) params['y'] = preset.y
    if (preset.animation !== undefined) params['animation'] = preset.animation
    const result = run('clip.addText', params)
    if (result && typeof result['clipId'] === 'string') {
      actions.select([result['clipId']])
    }
  }

  return (
    <div className="rise lib-tab-stack">
      <SubtitleOptions />

      <AnimationsSection selectedClip={selectedClip} selection={selection} />

      <div className="section-title">Estilos de texto</div>

      <CatalogControls
        query={query}
        onQueryChange={setQuery}
        placeholder="Buscar estilo de texto…"
        categoryOptions={categoryOptions}
        category={category}
        onCategoryChange={setCategory}
        onlyFavorites={onlyFavorites}
        onToggleFavorites={() => setOnlyFavorites((v) => !v)}
        favCount={favorites.count}
        shownCount={filtered.length}
        totalCount={TEXT_PRESETS.length}
        noun="estilos"
      />

      {filtered.length === 0 ? (
        <CatalogEmpty
          noun="estilos"
          query={query}
          category={category}
          onlyFavorites={onlyFavorites}
          favCount={favorites.count}
          onReset={resetFilters}
        />
      ) : (
        <div className="lib-grid">
          {visibleItems.map((preset) => (
            <TextPresetCard
              key={preset.id}
              preset={preset}
              favorite={favorites.set.has(preset.id)}
              onToggleFavorite={() => favorites.toggle(preset.id)}
              onSelect={() => addPreset(preset)}
            />
          ))}
        </div>
      )}

      {hasMore && <div ref={sentinelRef} className="lib-sentinel" aria-hidden="true" />}
    </div>
  )
}

/* ---------- Thumbnail sheets ---------- */

const TRANSITION_MIME = 'application/x-hexcut-transition'

const SHEETS = {
  transitions: { url: transitionSheet, ...thumbs.transitions },
  effects: { url: effectSheet, ...thumbs.effects }
}

/** Recorta de su hoja la miniatura de una transición o un efecto (ver scripts/thumbnails.mjs). */
function thumbStyle(kind: keyof typeof SHEETS, id: string) {
  const { url, columns, rows, ids } = SHEETS[kind]
  const i = Math.max(0, ids.indexOf(id))
  return {
    backgroundImage: `url(${url})`,
    backgroundSize: `${columns * 100}% ${rows * 100}%`,
    backgroundPosition: `${((i % columns) / Math.max(1, columns - 1)) * 100}% ${(Math.floor(i / columns) / Math.max(1, rows - 1)) * 100}%`
  }
}

/* ---------- Transitions tab ---------- */


function TransitionCard({
  item,
  active,
  favorite,
  onToggleFavorite,
  onApply
}: {
  item: TransitionInfo
  active: boolean
  favorite: boolean
  onToggleFavorite: () => void
  onApply: () => void
}) {
  // La imagen fija sale de la hoja ya dibujada; solo la animación usa la GPU.
  const [playing, setPlaying] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const delayRef = useRef(0)
  const rafRef = useRef(0)

  useEffect(() => stopHover, [])

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!playing || !ctx) return
    const started = performance.now()
    const totalMs = 1400
    const activeMs = 1050
    const tick = (now: number) => {
      const elapsed = (now - started) % totalMs
      drawTransition(ctx, item.id, elapsed < activeMs ? elapsed / activeMs : 1)
      rafRef.current = requestAnimationFrame(tick)
    }
    tick(started)
    return () => cancelAnimationFrame(rafRef.current)
  }, [playing, item.id])

  // Al bajar con la rueda las tarjetas pasan bajo el puntero: solo anima la que se queda quieta.
  const startHover = () => {
    if (prefersReducedMotion()) return
    const ticket = (delayRef.current = window.setTimeout(() => {
      void prepareTransition(item.id).then(() => delayRef.current === ticket && setPlaying(true))
    }, 180))
  }

  function stopHover() {
    clearTimeout(delayRef.current)
    delayRef.current = 0
    setPlaying(false)
  }

  return (
    <div
      role="button"
      tabIndex={0}
      className={`lib-card chamfer ${active ? 'active' : ''}`}
      title={`Aplicar transición "${item.name}" (${item.category}) al inicio del clip seleccionado, o arrástrala entre dos clips`}
      draggable
      onDragStart={(e) => {
        stopHover()
        e.dataTransfer.setData(TRANSITION_MIME, item.id)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onMouseEnter={startHover}
      onMouseLeave={stopHover}
      onClick={onApply}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onApply()
        }
      }}
    >
      <div className="lib-thumb">
        <div className="lib-thumb-sheet" style={thumbStyle('transitions', item.id)} />
        {playing && <canvas ref={canvasRef} width={PREVIEW_WIDTH} height={PREVIEW_HEIGHT} />}
        <FavoriteButton active={favorite} name={item.name} onToggle={onToggleFavorite} />
      </div>
      <span className="lib-card-name">{item.name}</span>
    </div>
  )
}

function TransitionsTab() {
  const project = useProject()
  const selection = useUi((s) => s.selection)
  const selectedClip = primaryClip(project, selection)
  const activeType = selectedClip?.transition?.type ?? null

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState(CAT_ALL)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const favorites = useFavorites('transitions')

  const categoryOptions = useMemo(
    () => buildCategoryOptions(TRANSITION_CATALOG, onlyFavorites, favorites.set),
    [onlyFavorites, favorites.set]
  )
  const filtered = useMemo(
    () => filterCatalog(TRANSITION_CATALOG, query, category, onlyFavorites, favorites.set),
    [query, category, onlyFavorites, favorites.set]
  )
  const { visibleItems, hasMore, sentinelRef } = useBatchedSlice(
    filtered,
    `${category}|${onlyFavorites ? 1 : 0}|${query}`
  )

  const resetFilters = () => {
    setQuery('')
    setCategory(CAT_ALL)
    setOnlyFavorites(false)
  }

  return (
    <div className="rise lib-tab-stack">
      <CatalogControls
        query={query}
        onQueryChange={setQuery}
        placeholder="Buscar transición…"
        categoryOptions={categoryOptions}
        category={category}
        onCategoryChange={setCategory}
        onlyFavorites={onlyFavorites}
        onToggleFavorites={() => setOnlyFavorites((v) => !v)}
        favCount={favorites.count}
        shownCount={filtered.length}
        totalCount={TRANSITION_CATALOG.length}
        noun="transiciones"
      />

      {filtered.length === 0 ? (
        <CatalogEmpty
          noun="transiciones"
          feminine
          query={query}
          category={category}
          onlyFavorites={onlyFavorites}
          favCount={favorites.count}
          onReset={resetFilters}
        />
      ) : (
        <div className="lib-grid">
          {visibleItems.map((item) => (
            <TransitionCard
              key={item.id}
              item={item}
              active={activeType === item.id}
              favorite={favorites.set.has(item.id)}
              onToggleFavorite={() => favorites.toggle(item.id)}
              onApply={() => actions.applyTransition(item.id)}
            />
          ))}
        </div>
      )}

      {hasMore && <div ref={sentinelRef} className="lib-sentinel" aria-hidden="true" />}
    </div>
  )
}

/* ---------- Filters tab ---------- */

function FilterCard({
  item,
  active,
  favorite,
  onToggleFavorite,
  onApply
}: {
  item: FilterRecipe
  active: boolean
  favorite: boolean
  onToggleFavorite: () => void
  onApply: () => void
}) {
  const { ref, visible } = useVisibleOnce<HTMLDivElement>()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!visible) return
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    drawFilter(ctx, item.id)
  }, [visible, item.id])

  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      className={`lib-card chamfer ${active ? 'active' : ''}`}
      title={`Aplicar filtro "${item.name}" (${item.category}) al clip seleccionado`}
      onClick={onApply}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onApply()
        }
      }}
    >
      <div className="lib-thumb">
        {visible ? (
          <canvas ref={canvasRef} width={PREVIEW_WIDTH} height={PREVIEW_HEIGHT} />
        ) : (
          <div className="lib-thumb-placeholder" />
        )}
        <FavoriteButton active={favorite} name={item.name} onToggle={onToggleFavorite} />
      </div>
      <span className="lib-card-name">{item.name}</span>
    </div>
  )
}

function FiltersTab() {
  const project = useProject()
  const selection = useUi((s) => s.selection)
  const selectedClip = primaryClip(project, selection)
  const activeFilter = selectedClip?.filter ?? null
  const hasActiveFilter = Boolean(selectedClip && activeFilter && activeFilter !== 'none')

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState(CAT_ALL)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const favorites = useFavorites('filters')

  const categoryOptions = useMemo(
    () => buildCategoryOptions(FILTER_CATALOG, onlyFavorites, favorites.set),
    [onlyFavorites, favorites.set]
  )
  const filtered = useMemo(
    () => filterCatalog(FILTER_CATALOG, query, category, onlyFavorites, favorites.set),
    [query, category, onlyFavorites, favorites.set]
  )
  const { visibleItems, hasMore, sentinelRef } = useBatchedSlice(
    filtered,
    `${category}|${onlyFavorites ? 1 : 0}|${query}`
  )

  const resetFilters = () => {
    setQuery('')
    setCategory(CAT_ALL)
    setOnlyFavorites(false)
  }

  return (
    <div className="rise lib-tab-stack">
      {hasActiveFilter && selectedClip && (
        <div className="lib-active-panel chamfer">
          <div className="lib-active-row">
            <span className="lib-active-title">
              Filtro aplicado: <strong>{filterRecipe(selectedClip.filter).name}</strong>
            </span>
            <button
              type="button"
              className="btn ghost lib-mini-btn danger"
              title="Quitar el filtro del clip seleccionado"
              onClick={() => run('clip.update', { clipIds: selection, filter: 'none' })}
            >
              Quitar
            </button>
          </div>
          <div className="lib-slider-row" title="Ajusta cuánto se nota el filtro sobre la imagen original">
            <label htmlFor="lib-filter-amount">Intensidad</label>
            <input
              id="lib-filter-amount"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={selectedClip.filterAmount}
              onChange={(e) =>
                run(
                  'clip.update',
                  { clipIds: selection, filterAmount: Number(e.target.value) },
                  { mergeKey: 'filterAmount' }
                )
              }
            />
            <output>{Math.round(selectedClip.filterAmount * 100)} %</output>
          </div>
        </div>
      )}

      <CatalogControls
        query={query}
        onQueryChange={setQuery}
        placeholder="Buscar filtro…"
        categoryOptions={categoryOptions}
        category={category}
        onCategoryChange={setCategory}
        onlyFavorites={onlyFavorites}
        onToggleFavorites={() => setOnlyFavorites((v) => !v)}
        favCount={favorites.count}
        shownCount={filtered.length}
        totalCount={FILTER_CATALOG.length}
        noun="filtros"
      />

      {filtered.length === 0 ? (
        <CatalogEmpty
          noun="filtros"
          query={query}
          category={category}
          onlyFavorites={onlyFavorites}
          favCount={favorites.count}
          onReset={resetFilters}
        />
      ) : (
        <div className="lib-grid">
          {visibleItems.map((item) => (
            <FilterCard
              key={item.id}
              item={item}
              active={activeFilter === item.id}
              favorite={favorites.set.has(item.id)}
              onToggleFavorite={() => favorites.toggle(item.id)}
              onApply={() => actions.applyFilter(item.id)}
            />
          ))}
        </div>
      )}

      {hasMore && <div ref={sentinelRef} className="lib-sentinel" aria-hidden="true" />}
    </div>
  )
}

/* ---------- Effects tab ---------- */

function EffectCard({
  item,
  active,
  favorite,
  onToggleFavorite,
  onToggleEffect
}: {
  item: EffectInfo
  active: boolean
  favorite: boolean
  onToggleFavorite: () => void
  onToggleEffect: () => void
}) {
  const [playing, setPlaying] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const delayRef = useRef(0)

  useEffect(() => () => clearTimeout(delayRef.current), [])

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!playing || !ctx) return
    const started = performance.now()
    let frame = 0
    let busy = false
    const tick = (now: number) => {
      if (!busy) {
        busy = true
        void drawEffect(ctx, item.id, (now - started) / 1000, 0.6)
          .catch(() => {})
          .finally(() => (busy = false))
      }
      frame = requestAnimationFrame(tick)
    }
    tick(started)
    return () => cancelAnimationFrame(frame)
  }, [playing, item.id])

  const startHover = () => {
    if (!item.animated || prefersReducedMotion()) return
    delayRef.current = window.setTimeout(() => setPlaying(true), 180)
  }

  const stopHover = () => {
    clearTimeout(delayRef.current)
    setPlaying(false)
  }

  return (
    <div
      role="button"
      tabIndex={0}
      className={`lib-card chamfer ${active ? 'active' : ''}`}
      title={
        active
          ? `Quitar efecto "${item.name}" del clip seleccionado`
          : `Añadir efecto "${item.name}" (${item.category}) al clip seleccionado`
      }
      onMouseEnter={startHover}
      onMouseLeave={stopHover}
      onClick={onToggleEffect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggleEffect()
        }
      }}
    >
      <div className="lib-thumb">
        <div className="lib-thumb-sheet" style={thumbStyle('effects', item.id)} />
        {playing && <canvas ref={canvasRef} width={PREVIEW_WIDTH} height={PREVIEW_HEIGHT} />}
        {item.animated && (
          <span className="lib-anim-dot hexagon" title="Efecto animado en el tiempo" />
        )}
        <FavoriteButton active={favorite} name={item.name} onToggle={onToggleFavorite} />
      </div>
      <span className="lib-card-name">{item.name}</span>
    </div>
  )
}

function EffectsTab() {
  const project = useProject()
  const selection = useUi((s) => s.selection)
  const selectedClip = primaryClip(project, selection)
  const activeEffects = selectedClip?.effects ?? []
  const activeTypes = useMemo(() => new Set(activeEffects.map((e) => e.type)), [activeEffects])

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState(CAT_ALL)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const favorites = useFavorites('effects')

  const categoryOptions = useMemo(
    () => buildCategoryOptions(EFFECT_CATALOG, onlyFavorites, favorites.set),
    [onlyFavorites, favorites.set]
  )
  const filtered = useMemo(
    () => filterCatalog(EFFECT_CATALOG, query, category, onlyFavorites, favorites.set),
    [query, category, onlyFavorites, favorites.set]
  )
  const { visibleItems, hasMore, sentinelRef } = useBatchedSlice(
    filtered,
    `${category}|${onlyFavorites ? 1 : 0}|${query}`
  )

  const resetFilters = () => {
    setQuery('')
    setCategory(CAT_ALL)
    setOnlyFavorites(false)
  }

  // Cada clip seleccionado conserva sus propios efectos: solo se añade o se quita este.
  const change = (patch: Record<string, unknown>, mergeKey?: string) => {
    if (!selection.length || !selectedClip) return toast('Selecciona un clip primero')
    run('clip.update', { clipIds: selection, ...patch }, mergeKey ? { mergeKey } : undefined)
  }

  const toggleEffect = (id: string) =>
    change(selectedClip?.effects.some((e) => e.type === id) ? { removeEffect: id } : { addEffect: { type: id, amount: 0.6 } })

  const updateEffectAmount = (type: string, amount: number) => change({ addEffect: { type, amount } }, `effectAmount:${type}`)

  const removeEffect = (type: string) => change({ removeEffect: type })

  return (
    <div className="rise lib-tab-stack">
      {selectedClip && activeEffects.length > 0 && (
        <div className="lib-active-panel chamfer">
          <div className="lib-active-row">
            <span className="lib-active-title">
              Efectos del clip ({activeEffects.length}/{MAX_EFFECTS})
            </span>
          </div>
          <div className="lib-effect-stack">
            {activeEffects.map((eff) => (
              <div key={eff.type} className="lib-effect-item">
                <div className="lib-effect-item-head">
                  <span className="lib-effect-item-name">{effectName(eff.type)}</span>
                  <button
                    type="button"
                    className="btn ghost icon lib-effect-remove danger"
                    title={`Quitar efecto "${effectName(eff.type)}"`}
                    aria-label={`Quitar efecto ${effectName(eff.type)}`}
                    onClick={() => removeEffect(eff.type)}
                  >
                    <X size={13} />
                  </button>
                </div>
                <div
                  className="lib-slider-row"
                  title={`Intensidad de "${effectName(eff.type)}"`}
                >
                  <label htmlFor={`lib-eff-${eff.type}`}>Intensidad</label>
                  <input
                    id={`lib-eff-${eff.type}`}
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={eff.amount}
                    onChange={(e) => updateEffectAmount(eff.type, Number(e.target.value))}
                  />
                  <output>{Math.round(eff.amount * 100)} %</output>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <CatalogControls
        query={query}
        onQueryChange={setQuery}
        placeholder="Buscar efecto…"
        categoryOptions={categoryOptions}
        category={category}
        onCategoryChange={setCategory}
        onlyFavorites={onlyFavorites}
        onToggleFavorites={() => setOnlyFavorites((v) => !v)}
        favCount={favorites.count}
        shownCount={filtered.length}
        totalCount={EFFECT_CATALOG.length}
        noun="efectos"
      />

      {filtered.length === 0 ? (
        <CatalogEmpty
          noun="efectos"
          query={query}
          category={category}
          onlyFavorites={onlyFavorites}
          favCount={favorites.count}
          onReset={resetFilters}
        />
      ) : (
        <div className="lib-grid">
          {visibleItems.map((item) => (
            <EffectCard
              key={item.id}
              item={item}
              active={activeTypes.has(item.id)}
              favorite={favorites.set.has(item.id)}
              onToggleFavorite={() => favorites.toggle(item.id)}
              onToggleEffect={() => toggleEffect(item.id)}
            />
          ))}
        </div>
      )}

      {hasMore && <div ref={sentinelRef} className="lib-sentinel" aria-hidden="true" />}
    </div>
  )
}

/* ---------- Main Library panel ---------- */

export function Library() {
  const leftTab = useUi((s) => s.leftTab)

  return (
    <aside className="panel library">
      <div className="panel-tabs" role="tablist" aria-label="Biblioteca">
        {TABS.map(({ id, label, tip, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={leftTab === id}
            title={tip}
            className={`btn ghost ${leftTab === id ? 'active' : ''}`}
            onClick={() => setUi({ leftTab: id })}
          >
            <Icon size={15} />
            <span className="lib-tab-label">{label}</span>
          </button>
        ))}
      </div>
      <div className="panel-body">
        {leftTab === 'media' && <MediaTab />}
        {leftTab === 'text' && <TextTab />}
        {leftTab === 'transitions' && <TransitionsTab />}
        {leftTab === 'filters' && <FiltersTab />}
        {leftTab === 'effects' && <EffectsTab />}
        {leftTab === 'sounds' && <SoundsTab />}
      </div>
    </aside>
  )
}
