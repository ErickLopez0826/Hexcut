import { Copy, Film, FolderOpen, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FORMATS, type FormatId } from '../../core/model.ts'
import type { ProjectSummary } from '../../shared/ipc.ts'
import { actions, bridge, toast } from '../app.ts'
import './home.css'

const FORMAT_ENTRIES = Object.entries(FORMATS) as [FormatId, (typeof FORMATS)[FormatId]][]

/** Formats seconds into mm:ss. */
function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

/** Formats a timestamp in ms as a human-readable relative date in Spanish. */
function formatRelativeDate(timestamp: number): string {
  const diffSec = Math.floor((Date.now() - timestamp) / 1000)
  if (diffSec < 60) return 'Hace un momento'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return diffMin === 1 ? 'Hace 1 minuto' : `Hace ${diffMin} minutos`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return diffHours === 1 ? 'Hace 1 hora' : `Hace ${diffHours} horas`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Ayer'
  if (diffDays < 7) return `Hace ${diffDays} días`
  const diffWeeks = Math.floor(diffDays / 7)
  if (diffDays < 30) return diffWeeks === 1 ? 'Hace 1 semana' : `Hace ${diffWeeks} semanas`
  const diffMonths = Math.floor(diffDays / 30)
  if (diffDays < 365) return diffMonths === 1 ? 'Hace 1 mes' : `Hace ${diffMonths} meses`
  const diffYears = Math.floor(diffDays / 365)
  return diffYears === 1 ? 'Hace 1 año' : `Hace ${diffYears} años`
}

/** Computes scaled preview dimensions matching the real aspect ratio of a format. */
function formatPreviewSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(64 / width, 46 / height)
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale)
  }
}

export function Home() {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const mountedRef = useRef(true)
  const renameInputRef = useRef<HTMLInputElement | null>(null)
  const cancelRenameRef = useRef(false)

  const loadProjects = useCallback(async () => {
    try {
      const list = await bridge.projectsList()
      if (!mountedRef.current) return
      setProjects([...list].sort((a, b) => b.updatedAt - a.updatedAt))
    } catch (error) {
      if (mountedRef.current) toast(`No se pudieron cargar los proyectos: ${(error as Error).message}`, 'error')
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void loadProjects()
    return () => {
      mountedRef.current = false
    }
  }, [loadProjects])

  useEffect(() => {
    if (!editingId) return
    const input = renameInputRef.current
    if (input) {
      input.focus()
      input.select()
    }
  }, [editingId])

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return projects
    return projects.filter((p) => p.name.toLowerCase().includes(term))
  }, [projects, query])

  const startRename = (project: ProjectSummary) => {
    cancelRenameRef.current = false
    setConfirmDeleteId(null)
    setEditingId(project.id)
    setDraftName(project.name)
  }

  const cancelRename = () => {
    cancelRenameRef.current = true
    setEditingId(null)
    setDraftName('')
  }

  const commitRename = async (project: ProjectSummary) => {
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false
      return
    }
    const nextName = draftName.trim()
    setEditingId(null)
    if (!nextName || nextName === project.name) return
    setBusyId(project.id)
    try {
      await actions.renameProject(project.id, nextName)
      await loadProjects()
    } catch (error) {
      toast(`No se pudo renombrar: ${(error as Error).message}`, 'error')
    } finally {
      if (mountedRef.current) setBusyId(null)
    }
  }

  const handleDuplicate = async (id: string) => {
    setConfirmDeleteId(null)
    setBusyId(id)
    try {
      await actions.duplicateProject(id)
      await loadProjects()
    } catch (error) {
      toast(`No se pudo duplicar: ${(error as Error).message}`, 'error')
    } finally {
      if (mountedRef.current) setBusyId(null)
    }
  }

  const handleDelete = async (id: string) => {
    setConfirmDeleteId(null)
    setBusyId(id)
    try {
      await actions.deleteProject(id)
      await loadProjects()
    } catch (error) {
      toast(`No se pudo eliminar: ${(error as Error).message}`, 'error')
    } finally {
      if (mountedRef.current) setBusyId(null)
    }
  }

  return (
    <div className="home">
      <header className="home-header">
        <span className="home-logo hexagon" aria-hidden="true" />
        <strong className="home-brand">Hexcut</strong>
        <span className="home-header-spacer" />
        <button type="button" className="btn" onClick={() => void actions.importProject()}>
          <FolderOpen size={15} />
          Abrir archivo .hexcut
        </button>
      </header>

      <main className="home-body">
        <section className="home-create" aria-labelledby="home-create-title">
          <div className="home-section-head">
            <h2 id="home-create-title" className="home-heading">Crear</h2>
          </div>
          <div className="home-formats">
            {FORMAT_ENTRIES.map(([id, format]) => {
              const size = formatPreviewSize(format.width, format.height)
              return (
                <button
                  key={id}
                  type="button"
                  className="home-format-card chamfer rise"
                  onClick={() => void actions.newProject(id)}
                >
                  <div className="home-format-stage" aria-hidden="true">
                    <span className="home-format-rect" style={{ width: size.width, height: size.height }}>
                      <Plus size={14} />
                    </span>
                  </div>
                  <div className="home-format-meta">
                    <span className="home-format-label">{format.label}</span>
                    <span className="home-format-size">{format.width} × {format.height}</span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        <section className="home-projects" aria-labelledby="home-projects-title">
          <div className="home-section-head">
            <h2 id="home-projects-title" className="home-heading">
              Tus proyectos
              {!loading && <span className="home-count chamfer">{projects.length}</span>}
            </h2>
            <div className="home-search">
              <Search size={14} className="home-search-icon" aria-hidden="true" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar proyecto..."
                aria-label="Buscar proyecto por nombre"
              />
              {query && (
                <button
                  type="button"
                  className="home-search-clear"
                  onClick={() => setQuery('')}
                  aria-label="Limpiar búsqueda"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="home-grid-scroll">
            {loading ? (
              <div className="home-state chamfer rise" role="status">
                <span className="home-state-spinner hexagon" aria-hidden="true" />
                <p className="home-state-title">Cargando tus proyectos...</p>
              </div>
            ) : projects.length === 0 ? (
              <div className="home-state chamfer rise">
                <span className="home-state-hex hexagon" aria-hidden="true">
                  <Film size={20} />
                </span>
                <p className="home-state-title">Todavía no tienes proyectos</p>
                <p className="home-state-desc">
                  Elige un formato arriba para empezar un video nuevo o abre un archivo .hexcut existente.
                </p>
                <div className="home-state-actions">
                  <button type="button" className="btn primary" onClick={() => void actions.newProject('youtube')}>
                    <Plus size={15} />
                    Crear primer proyecto
                  </button>
                  <button type="button" className="btn" onClick={() => void actions.importProject()}>
                    <FolderOpen size={15} />
                    Abrir archivo .hexcut
                  </button>
                </div>
              </div>
            ) : filtered.length === 0 ? (
              <div className="home-state chamfer rise">
                <span className="home-state-hex hexagon" aria-hidden="true">
                  <Search size={18} />
                </span>
                <p className="home-state-title">Sin resultados para «{query.trim()}»</p>
                <p className="home-state-desc">Prueba con otro nombre o limpia el buscador para ver todos tus proyectos.</p>
                <div className="home-state-actions">
                  <button type="button" className="btn" onClick={() => setQuery('')}>
                    Mostrar todos
                  </button>
                </div>
              </div>
            ) : (
              <div className="home-grid">
                {filtered.map((project) => {
                  const isEditing = editingId === project.id
                  const isConfirming = confirmDeleteId === project.id
                  const isBusy = busyId === project.id
                  const formatLabel = FORMATS[project.format]?.label ?? project.format

                  return (
                    <article
                      key={project.id}
                      className={`home-card chamfer rise${isConfirming ? ' is-confirming' : ''}${isBusy ? ' is-busy' : ''}`}
                      tabIndex={isEditing || isConfirming ? -1 : 0}
                      onClick={() => {
                        if (!isEditing && !isConfirming && !isBusy) void actions.openProject(project.id)
                      }}
                      onKeyDown={(e) => {
                        if (isEditing || isConfirming || isBusy) return
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          void actions.openProject(project.id)
                        }
                      }}
                    >
                      <div className="home-thumb">
                        {project.thumbnail ? (
                          <img src={project.thumbnail} alt="" loading="lazy" />
                        ) : (
                          <span className="home-thumb-empty hexagon" aria-hidden="true">
                            <Film size={18} />
                          </span>
                        )}
                        <span className="home-format-badge">{formatLabel}</span>
                        <span className="home-duration">{formatDuration(project.duration)}</span>
                      </div>

                      <div className="home-card-body">
                        <div className="home-card-top">
                          {isEditing ? (
                            <input
                              ref={renameInputRef}
                              type="text"
                              className="home-card-input"
                              value={draftName}
                              aria-label="Nuevo nombre del proyecto"
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setDraftName(e.target.value)}
                              onBlur={() => void commitRename(project)}
                              onKeyDown={(e) => {
                                e.stopPropagation()
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  e.currentTarget.blur()
                                } else if (e.key === 'Escape') {
                                  e.preventDefault()
                                  cancelRename()
                                }
                              }}
                            />
                          ) : (
                            <span className="home-card-name" title={project.name}>{project.name}</span>
                          )}
                        </div>

                        <div className="home-card-footer">
                          <span className="home-card-date">{formatRelativeDate(project.updatedAt)}</span>
                          <div className="home-card-actions" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              className="btn ghost icon"
                              title="Renombrar"
                              aria-label={`Renombrar ${project.name}`}
                              onClick={() => startRename(project)}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn ghost icon"
                              title="Duplicar"
                              aria-label={`Duplicar ${project.name}`}
                              onClick={() => void handleDuplicate(project.id)}
                            >
                              <Copy size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn ghost icon danger"
                              title="Eliminar"
                              aria-label={`Eliminar ${project.name}`}
                              onClick={() => {
                                setEditingId(null)
                                setConfirmDeleteId(project.id)
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>

                      {isConfirming && (
                        <div
                          className="home-confirm"
                          role="alertdialog"
                          aria-label={`Confirmar eliminación de ${project.name}`}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.stopPropagation()
                              setConfirmDeleteId(null)
                            }
                          }}
                        >
                          <span className="home-confirm-icon hexagon" aria-hidden="true">
                            <Trash2 size={16} />
                          </span>
                          <p className="home-confirm-title">¿Eliminar proyecto?</p>
                          <p className="home-confirm-text">Se enviará a la papelera de Windows.</p>
                          <div className="home-confirm-buttons">
                            <button
                              type="button"
                              className="btn"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              className="btn home-btn-danger"
                              onClick={() => void handleDelete(project.id)}
                            >
                              Eliminar
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  )
}
