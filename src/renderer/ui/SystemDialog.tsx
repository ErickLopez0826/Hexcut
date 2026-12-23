import { Cpu, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { featureReport, type FeatureStatus, type SystemInfo } from '../../shared/requirements.ts'
import { setUi, useUi } from '../app.ts'
import './dialogs.css'
import './system.css'

const STATUS_LABELS: Record<FeatureStatus, string> = {
  ok: 'Va bien',
  slow: 'Lento',
  limited: 'Con límites',
  no: 'No disponible'
}

function formatRam(ramGB: number): string {
  return `${Math.round(ramGB)} GB`
}

function formatVram(vramGB: number): string {
  const rounded = Math.round(vramGB * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : String(rounded).replace('.', ',')} GB`
}

function formatThreads(threads: number): string {
  return threads === 1 ? '1 hilo' : `${threads} hilos`
}

export function SystemDialog() {
  const open = useUi((s) => s.systemOpen)
  const [info, setInfo] = useState<SystemInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  const features = useMemo(() => (info ? featureReport(info) : []), [info])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError(null)
    window.hexcut
      .systemInfo()
      .then((data) => {
        if (!cancelled) setInfo(data)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error && err.message ? err.message : 'No se pudo comprobar tu equipo.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setUi({ systemOpen: false })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  if (!open) return null

  const close = () => setUi({ systemOpen: false })
  const cpuName = info ? info.cpu.trim() || 'No detectado' : ''
  const gpuName = info?.gpu ? info.gpu.name.trim() || (info.gpu.nvidia ? 'NVIDIA' : 'Detectada') : null

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        className="modal system-modal chamfer rise"
        role="dialog"
        aria-modal="true"
        aria-labelledby="system-dialog-title"
      >
        <header className="modal-head">
          <h2 id="system-dialog-title" className="modal-title">
            <Cpu size={16} aria-hidden="true" /> Tu equipo
          </h2>
          <button type="button" className="btn ghost icon" onClick={close} aria-label="Cerrar">
            <X size={16} />
          </button>
        </header>

        <div className="modal-body system-body">
          {error ? (
            <p className="system-state error" role="alert">
              {error}
            </p>
          ) : !info ? (
            <p className="system-state" role="status">
              Comprobando tu equipo…
            </p>
          ) : (
            <>
              <section className="system-hardware" aria-label="Resumen del equipo">
                <div className="system-hw-item">
                  <span className="system-hw-label">Procesador</span>
                  <span className="system-hw-value">
                    {cpuName} <span className="system-hw-meta">· {formatThreads(info.threads)}</span>
                  </span>
                </div>
                <div className="system-hw-item">
                  <span className="system-hw-label">Memoria</span>
                  <span className="system-hw-value">{formatRam(info.ramGB)}</span>
                </div>
                <div className="system-hw-item">
                  <span className="system-hw-label">Tarjeta gráfica</span>
                  {info.gpu ? (
                    <span className="system-hw-value">
                      {gpuName}
                      {info.gpu.vramGB !== null && (
                        <span className="system-hw-meta"> · {formatVram(info.gpu.vramGB)}</span>
                      )}
                    </span>
                  ) : (
                    <span className="system-hw-value muted">No detectada</span>
                  )}
                </div>
              </section>

              <ul className="system-features" aria-label="Funciones en este equipo">
                {features.map((feature) => (
                  <li key={feature.id} className="system-feature">
                    <div className="system-feature-head">
                      <span className="system-feature-name">{feature.label}</span>
                      <span className={`system-status status-${feature.status}`}>
                        {STATUS_LABELS[feature.status]}
                      </span>
                    </div>
                    <p className="system-feature-detail">{feature.detail}</p>
                    <dl className="system-specs">
                      <dt>Mínimo</dt>
                      <dd>{feature.minimum}</dd>
                      <dt>Recomendado</dt>
                      <dd>{feature.recommended}</dd>
                      <dt>Descarga</dt>
                      <dd>{feature.download}</dd>
                    </dl>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <footer className="modal-foot system-foot">
          <p className="system-footnote">Cifras orientativas, medidas en un equipo concreto.</p>
          <button type="button" className="btn ghost" onClick={close}>
            Cerrar
          </button>
        </footer>
      </div>
    </div>
  )
}
