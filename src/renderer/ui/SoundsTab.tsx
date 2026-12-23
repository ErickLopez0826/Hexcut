import { Play, Plus, Search, Square, Star, X } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { SOUND_CATALOG, SOUND_CATEGORIES, type Sound } from '../../core/catalog/sounds.ts'
import { actions, useUi } from '../app.ts'
import { Select, type SelectOption } from './controls/Select.tsx'
import './sounds.css'

const FAVORITES_KEY = 'hexcut:sounds:favorites'
const CAT_ALL = '__all__'

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function readFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function writeFavorites(ids: string[]): void {
  try {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids))
  } catch {
    // Ignore storage quota or privacy restrictions.
  }
}

function useSoundFavorites() {
  const [ids, setIds] = useState<string[]>(readFavorites)
  const set = useMemo(() => new Set(ids), [ids])

  const toggle = useCallback((id: string) => {
    setIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      writeFavorites(next)
      return next
    })
  }, [])

  return { set, toggle, count: ids.length }
}

function formatSoundDuration(seconds: number): string {
  const clamped = Math.max(0.1, seconds)
  return `${clamped.toFixed(1).replace('.', ',')} s`
}

function SoundRow({
  sound,
  playing,
  favorite,
  onPreview,
  onAdd,
  onToggleFavorite
}: {
  sound: Sound
  playing: boolean
  favorite: boolean
  onPreview: () => void
  onAdd: () => void
  onToggleFavorite: () => void
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      className={`sound-row chamfer ${playing ? 'playing' : ''}`}
      title={`${sound.name} (${sound.category}) — Clic para escuchar, doble clic o arrastra para añadir`}
      aria-label={`${sound.name}, ${formatSoundDuration(sound.duration)}${playing ? ', reproduciendo' : ''}`}
      onClick={onPreview}
      onDoubleClick={onAdd}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onPreview()
        }
      }}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-hexcut-sound', sound.id)
        e.dataTransfer.effectAllowed = 'copy'
      }}
    >
      <button
        type="button"
        className={`sound-play-btn hexagon ${playing ? 'active' : ''}`}
        title={playing ? `Detener "${sound.name}"` : `Escuchar "${sound.name}"`}
        aria-label={playing ? `Detener ${sound.name}` : `Escuchar ${sound.name}`}
        aria-pressed={playing}
        onClick={(e) => {
          e.stopPropagation()
          onPreview()
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {playing ? <Square size={9} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
      </button>

      <span className="sound-name">{sound.name}</span>

      {playing && (
        <span className="sound-wave" aria-hidden="true">
          <span className="sound-wave-bar" />
          <span className="sound-wave-bar" />
          <span className="sound-wave-bar" />
          <span className="sound-wave-bar" />
        </span>
      )}

      <span className="sound-duration">{formatSoundDuration(sound.duration)}</span>

      <button
        type="button"
        className={`sound-fav-btn hexagon ${favorite ? 'active' : ''}`}
        title={favorite ? `Quitar "${sound.name}" de favoritos` : `Guardar "${sound.name}" en favoritos`}
        aria-label={favorite ? `Quitar ${sound.name} de favoritos` : `Guardar ${sound.name} en favoritos`}
        aria-pressed={favorite}
        onClick={(e) => {
          e.stopPropagation()
          onToggleFavorite()
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Star size={12} fill={favorite ? 'currentColor' : 'none'} />
      </button>

      <button
        type="button"
        className="btn ghost icon sound-add-btn"
        title={`Añadir "${sound.name}" a la línea de tiempo`}
        aria-label={`Añadir ${sound.name} a la línea de tiempo`}
        onClick={(e) => {
          e.stopPropagation()
          onAdd()
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Plus size={13} />
      </button>
    </div>
  )
}

export function SoundsTab() {
  const previewingSound = useUi((s) => s.previewingSound)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState(CAT_ALL)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const favorites = useSoundFavorites()

  const categoryOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>()
    for (const cat of SOUND_CATEGORIES) counts.set(cat, 0)
    let scopeTotal = 0

    for (const sound of SOUND_CATALOG) {
      if (onlyFavorites && !favorites.set.has(sound.id)) continue
      scopeTotal++
      counts.set(sound.category, (counts.get(sound.category) ?? 0) + 1)
    }

    return [
      { value: CAT_ALL, label: 'Todas las categorías', hint: String(scopeTotal) },
      ...SOUND_CATEGORIES.map((cat) => ({
        value: cat,
        label: cat,
        hint: String(counts.get(cat) ?? 0)
      }))
    ]
  }, [onlyFavorites, favorites.set])

  const filtered = useMemo(() => {
    const needle = normalizeText(query.trim())
    return SOUND_CATALOG.filter((sound) => {
      if (onlyFavorites && !favorites.set.has(sound.id)) return false
      if (category !== CAT_ALL && sound.category !== category) return false
      if (!needle) return true
      return (
        normalizeText(sound.name).includes(needle) ||
        normalizeText(sound.category).includes(needle)
      )
    })
  }, [query, category, onlyFavorites, favorites.set])

  const grouped = useMemo(() => {
    if (category !== CAT_ALL) return null
    const byCategory = new Map<string, Sound[]>()
    for (const sound of filtered) {
      const list = byCategory.get(sound.category)
      if (list) list.push(sound)
      else byCategory.set(sound.category, [sound])
    }
    return SOUND_CATEGORIES.flatMap((cat) => {
      const items = byCategory.get(cat)
      return items && items.length > 0 ? [{ category: cat, items }] : []
    })
  }, [category, filtered])

  const resetFilters = () => {
    setQuery('')
    setCategory(CAT_ALL)
    setOnlyFavorites(false)
  }

  const trimmedQuery = query.trim()
  const hasQuery = trimmedQuery.length > 0
  const hasCategory = category !== CAT_ALL

  let emptyMessage: string
  if (onlyFavorites && favorites.count === 0) {
    emptyMessage = 'Aún no tienes sonidos favoritos. Pulsa la estrella en cualquier sonido para guardarlo.'
  } else if (onlyFavorites && hasCategory && hasQuery) {
    emptyMessage = `No hay sonidos favoritos en «${category}» que coincidan con «${trimmedQuery}».`
  } else if (onlyFavorites && hasCategory) {
    emptyMessage = `No tienes sonidos favoritos en «${category}».`
  } else if (onlyFavorites && hasQuery) {
    emptyMessage = `No hay sonidos favoritos que coincidan con «${trimmedQuery}».`
  } else if (hasCategory && hasQuery) {
    emptyMessage = `No hay sonidos en «${category}» que coincidan con «${trimmedQuery}».`
  } else if (hasQuery) {
    emptyMessage = `No se encontraron sonidos para «${trimmedQuery}».`
  } else if (hasCategory) {
    emptyMessage = `No hay sonidos en «${category}».`
  } else {
    emptyMessage = 'No hay sonidos disponibles.'
  }

  const favTitle = onlyFavorites
    ? 'Mostrando solo favoritos — pulsa para ver todo'
    : favorites.count > 0
      ? `Mostrar solo favoritos (${favorites.count})`
      : 'Mostrar solo favoritos'

  const renderRow = (sound: Sound) => (
    <SoundRow
      key={sound.id}
      sound={sound}
      playing={previewingSound === sound.id}
      favorite={favorites.set.has(sound.id)}
      onPreview={() => void actions.previewSound(sound.id)}
      onAdd={() => void actions.addSound(sound.id)}
      onToggleFavorite={() => favorites.toggle(sound.id)}
    />
  )

  return (
    <div className="rise lib-tab-stack sounds-tab">
      <div className="lib-controls">
        <div className="lib-search-row">
          <div className="lib-search-wrap">
            <Search size={14} className="lib-search-icon" aria-hidden="true" />
            <input
              type="text"
              className="lib-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar sonido…"
              aria-label="Buscar sonido"
              title="Buscar por nombre o categoría (ignora mayúsculas y tildes)"
            />
            {query && (
              <button
                type="button"
                className="btn ghost icon lib-search-clear"
                onClick={() => setQuery('')}
                title="Limpiar búsqueda"
                aria-label="Limpiar búsqueda"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            className={`lib-fav-filter chamfer ${onlyFavorites ? 'active' : ''}`}
            aria-pressed={onlyFavorites}
            aria-label="Solo favoritos"
            title={favTitle}
            onClick={() => setOnlyFavorites((v) => !v)}
          >
            <Star size={14} fill={onlyFavorites ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        </div>

        <Select
          value={category}
          onChange={setCategory}
          options={categoryOptions}
          ariaLabel="Categoría de sonidos"
          title="Filtrar sonidos por categoría"
          className="lib-category-select"
        />

        <div className="lib-count-bar">
          <span>
            {filtered.length === SOUND_CATALOG.length
              ? `${SOUND_CATALOG.length} sonidos`
              : `${filtered.length} de ${SOUND_CATALOG.length} sonidos`}
          </span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="lib-empty">
          <span>{emptyMessage}</span>
          <button
            type="button"
            className="btn lib-empty-btn"
            title="Quitar los filtros activos y mostrar todo"
            onClick={resetFilters}
          >
            Ver todo
          </button>
        </div>
      ) : grouped ? (
        <div className="sounds-groups">
          {grouped.map((group) => (
            <section key={group.category} className="sounds-group" aria-label={group.category}>
              <div className="sounds-group-head">
                <span className="sounds-group-title">{group.category}</span>
                <span className="sounds-group-count">{group.items.length}</span>
              </div>
              <div className="sounds-list">{group.items.map(renderRow)}</div>
            </section>
          ))}
        </div>
      ) : (
        <div className="sounds-list">{filtered.map(renderRow)}</div>
      )}

      <p className="sounds-footer">Efectos CC0 · libres para cualquier video</p>
    </div>
  )
}
