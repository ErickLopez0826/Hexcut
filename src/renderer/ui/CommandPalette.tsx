import { Cpu, AudioLines, Blend, Bookmark, Copy, FileInput, FileOutput, FilePlus2, Film, FolderOpen, Magnet, MessageSquare, Minimize2, Monitor, Music, Redo2, Save, Scissors, Search, SlidersHorizontal, Smartphone, Square, Trash2, Type, Undo2, Unlink, VolumeX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { EFFECT_CATALOG } from '../../core/catalog/effects.ts'
import { FILTER_CATALOG } from '../../core/catalog/filters.ts'
import { TRANSITION_CATALOG } from '../../core/catalog/transitions.ts'
import { FORMATS, type FormatId } from '../../core/model.ts'
import { actions, currentTime, run, setUi, toast, useUi } from '../app.ts'
import './dialogs.css'

interface PaletteCommand {
  id: string
  title: string
  description: string
  shortcut?: string
  icon: ReactNode
  execute: () => void
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function formatIcon(id: FormatId): ReactNode {
  const { width, height } = FORMATS[id]
  if (height > width) return <Smartphone size={15} />
  if (height === width) return <Square size={15} />
  return <Monitor size={15} />
}

function buildCommands(snapping: boolean): PaletteCommand[] {
  const list: PaletteCommand[] = [
    {
      id: 'import',
      title: 'Importar archivos',
      description: 'Añade videos, imágenes o audio a la biblioteca',
      shortcut: 'Ctrl+I',
      icon: <FileInput size={15} />,
      execute: () => void actions.importFiles()
    },
    {
      id: 'system',
      title: 'Tu equipo y requisitos',
      description: 'Qué funciona en este ordenador y qué necesita cada función',
      icon: <Cpu size={15} />,
      execute: () => setUi({ systemOpen: true })
    },
    {
      id: 'export',
      title: 'Exportar video',
      description: 'Abre el diálogo para guardar el video en MP4',
      shortcut: 'Ctrl+E',
      icon: <FileOutput size={15} />,
      execute: () => setUi({ exportOpen: true })
    },
    {
      id: 'save',
      title: 'Guardar copia en un archivo',
      description: 'El proyecto se guarda solo; esto crea además un archivo .hexcut',
      shortcut: 'Ctrl+S',
      icon: <Save size={15} />,
      execute: () => void actions.save()
    },
    {
      id: 'open',
      title: 'Abrir proyecto',
      description: 'Abre un proyecto .hexcut guardado en el equipo',
      shortcut: 'Ctrl+O',
      icon: <FolderOpen size={15} />,
      execute: () => void actions.open()
    },
    {
      id: 'home',
      title: 'Mis proyectos',
      description: 'Vuelve al menú principal',
      icon: <FolderOpen size={15} />,
      execute: () => void actions.goHome()
    },
    {
      id: 'new',
      title: 'Proyecto nuevo',
      description: 'Crea otro proyecto; el actual queda guardado',
      icon: <FilePlus2 size={15} />,
      execute: () => void actions.newProject()
    },
    {
      id: 'undo',
      title: 'Deshacer',
      description: 'Revierte la última acción realizada',
      shortcut: 'Ctrl+Z',
      icon: <Undo2 size={15} />,
      execute: () => actions.undo()
    },
    {
      id: 'redo',
      title: 'Rehacer',
      description: 'Vuelve a aplicar la última acción deshecha',
      shortcut: 'Ctrl+Y',
      icon: <Redo2 size={15} />,
      execute: () => actions.redo()
    },
    {
      id: 'split',
      title: 'Cortar',
      description: 'Divide los clips en la posición del cursor',
      shortcut: 'S',
      icon: <Scissors size={15} />,
      execute: () => actions.split()
    },
    {
      id: 'delete',
      title: 'Borrar',
      description: 'Elimina los clips seleccionados dejando el hueco',
      shortcut: 'Supr',
      icon: <Trash2 size={15} />,
      execute: () => actions.remove(false)
    },
    {
      id: 'delete-ripple',
      title: 'Borrar y juntar',
      description: 'Elimina la selección y cierra el espacio siguiente',
      shortcut: 'Mayús+Supr',
      icon: <Trash2 size={15} />,
      execute: () => actions.remove(true)
    },
    {
      id: 'duplicate',
      title: 'Duplicar',
      description: 'Crea una copia del clip seleccionado',
      shortcut: 'Ctrl+D',
      icon: <Copy size={15} />,
      execute: () => actions.duplicate()
    },
    {
      id: 'detach-audio',
      title: 'Separar audio',
      description: 'Extrae el audio del video seleccionado a su propia pista',
      icon: <Unlink size={15} />,
      execute: () => actions.detachAudio()
    },
    {
      id: 'split-voices',
      title: 'Separar voces de música y ruido',
      description: 'Pone las voces y el resto del sonido del clip seleccionado en pistas distintas',
      icon: <AudioLines size={15} />,
      execute: () => void actions.separateAudio()
    },
    {
      id: 'cut-silences',
      title: 'Quitar silencios',
      description: 'Detecta y elimina pausas silenciosas del clip seleccionado',
      icon: <VolumeX size={15} />,
      execute: () => void actions.cutSilences()
    },
    {
      id: 'subtitles',
      title: 'Subtítulos automáticos',
      description: 'Transcribe lo que se dice y lo añade como subtítulos',
      icon: <Type size={15} />,
      execute: () => void actions.autoSubtitles()
    },
    {
      id: 'split-scenes',
      title: 'Separar escenas',
      description: 'Corta el clip de video seleccionado en cada cambio de plano',
      icon: <Scissors size={15} />,
      execute: () => void actions.splitScenes()
    },
    {
      id: 'add-text',
      title: 'Añadir texto',
      description: 'Crea un título en la posición actual del cursor',
      icon: <Type size={15} />,
      execute: () => void actions.addText()
    },
    {
      id: 'add-marker',
      title: 'Añadir marcador',
      description: 'Coloca una referencia visual en el cursor',
      shortcut: 'M',
      icon: <Bookmark size={15} />,
      execute: () => void run('marker.add', { time: currentTime() })
    },
    {
      id: 'add-video-track',
      title: 'Añadir pista de video',
      description: 'Crea una nueva pista visual encima de las actuales',
      icon: <Film size={15} />,
      execute: () => void run('track.add', { kind: 'visual' })
    },
    {
      id: 'add-audio-track',
      title: 'Añadir pista de audio',
      description: 'Crea una nueva pista para música, voz o efectos',
      icon: <Music size={15} />,
      execute: () => void run('track.add', { kind: 'audio' })
    },
    {
      id: 'close-gaps',
      title: 'Cerrar huecos',
      description: 'Junta todos los clips desbloqueados sin dejar espacios',
      icon: <Minimize2 size={15} />,
      execute: () => void run('timeline.closeGaps', {})
    },
    {
      id: 'toggle-snapping',
      title: snapping ? 'Desactivar imán' : 'Activar imán',
      description: 'Activa o desactiva el ajuste magnético al mover clips',
      icon: <Magnet size={15} />,
      execute: () => setUi({ snapping: !useUi.getState().snapping })
    },
    {
      id: 'open-chat',
      title: 'Abrir asistente',
      description: 'Muestra el panel del asistente de IA',
      icon: <MessageSquare size={15} />,
      execute: () => setUi({ rightTab: 'chat' })
    }
  ]

  for (const id of Object.keys(FORMATS) as FormatId[]) {
    const format = FORMATS[id]
    const vertical = format.height > format.width
    list.push({
      id: `format-${id}`,
      title: `Formato: ${format.label}`,
      description: `Cambia el lienzo a ${format.width} × ${format.height}`,
      icon: formatIcon(id),
      execute: () => {
        run('project.settings', { format: id, fit: vertical ? 'blur' : 'contain' })
      }
    })
  }

  for (const { id, name, category } of TRANSITION_CATALOG) {
    list.push({
      id: `transition-${id}`,
      title: `Transición: ${name}`,
      description: `${category}. Se aplica al inicio del clip seleccionado`,
      icon: <Blend size={15} />,
      execute: () => actions.applyTransition(id)
    })
  }

  for (const { id, name, category } of FILTER_CATALOG) {
    list.push({
      id: `filter-${id}`,
      title: `Filtro: ${name}`,
      description: `${category}. Se aplica al clip seleccionado`,
      icon: <SlidersHorizontal size={15} />,
      execute: () => actions.applyFilter(id)
    })
  }

  for (const { id, name, category } of EFFECT_CATALOG) {
    list.push({
      id: `effect-${id}`,
      title: `Efecto: ${name}`,
      description: `${category}. Se añade al clip seleccionado`,
      icon: <Blend size={15} />,
      execute: () => {
        const { selection } = useUi.getState()
        if (!selection.length) return toast('Selecciona un clip primero')
        run('clip.update', { clipIds: selection, addEffect: { type: id, amount: 0.6 } })
      }
    })
  }

  return list
}

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen)
  const snapping = useUi((s) => s.snapping)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  const commands = useMemo(() => buildCommands(snapping), [snapping])

  const filtered = useMemo(() => {
    const terms = normalizeText(query).split(/\s+/).filter(Boolean)
    if (terms.length === 0) return commands.slice(0, 60)
    return commands.filter((cmd) => {
      const haystack = normalizeText(`${cmd.title} ${cmd.description}`)
      return terms.every((term) => haystack.includes(term))
    }).slice(0, 60)
  }, [commands, query])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex, filtered.length])

  useEffect(() => {
    if (!open) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setUi({ paletteOpen: false })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  if (!open) return null

  const close = () => setUi({ paletteOpen: false })

  const executeItem = (item: PaletteCommand | undefined) => {
    if (!item) return
    close()
    item.execute()
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (filtered.length > 0) setActiveIndex((i) => (i + 1) % filtered.length)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (filtered.length > 0) setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      executeItem(filtered[activeIndex])
    }
  }

  return (
    <div
      className="modal-backdrop palette-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="palette chamfer rise" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
        <div className="palette-search">
          <Search size={16} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="Buscar acción, formato, transición o filtro…"
            aria-label="Buscar acción"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>

        <div className="palette-list" role="listbox" aria-label="Acciones disponibles">
          {filtered.length === 0 ? (
            <div className="palette-empty">No hay acciones que coincidan con «{query}».</div>
          ) : (
            filtered.map((item, index) => {
              const active = index === activeIndex
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[index] = el
                  }}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`palette-item ${active ? 'active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => executeItem(item)}
                >
                  <span className="palette-item-icon chamfer">{item.icon}</span>
                  <span className="palette-item-copy">
                    <span className="palette-item-title">{item.title}</span>
                    <span className="palette-item-desc">{item.description}</span>
                  </span>
                  {item.shortcut && <kbd>{item.shortcut}</kbd>}
                </button>
              )
            })
          )}
        </div>

        <footer className="palette-foot">
          <span>
            <kbd>↑↓</kbd>Moverse
          </span>
          <span>
            <kbd>Enter</kbd>Ejecutar
          </span>
          <span>
            <kbd>Esc</kbd>Cerrar
          </span>
        </footer>
      </div>
    </div>
  )
}
