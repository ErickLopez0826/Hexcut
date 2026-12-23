/** Qué puede cambiar la IA: un interruptor por pista y la lista de clips protegidos. */
import { ShieldCheck, X } from 'lucide-react'
import { useState } from 'react'
import { actions, useProject } from '../app.ts'
import { Toggle } from './controls/Toggle.tsx'
import './aimark.css'

export function usePermissions() {
  const [open, setOpen] = useState(false)
  const tracks = useProject().tracks
  const count = tracks.reduce((n, t) => n + (t.aiLock ? 1 : t.clips.filter((c) => c.aiLock).length), 0)

  const button = (
    <button
      type="button"
      className={`btn ghost icon ai-perms-button${count ? ' active' : ''}`}
      aria-label="Permisos de la IA"
      aria-expanded={open}
      title="Permisos de la IA: elige qué no puede cambiar"
      onClick={() => setOpen(!open)}
    >
      <ShieldCheck size={14} />
      {count > 0 && <span className="ai-perms-count">{count}</span>}
    </button>
  )

  // La pista de arriba en la línea de tiempo es la última de la lista.
  const ordered = [...tracks].reverse()
  const clips = ordered.flatMap((t) => (t.aiLock ? [] : t.clips.filter((c) => c.aiLock).map((c) => ({ clip: c, track: t }))))

  const panel = open && (
    <div className="ai-perms rise" role="region" aria-label="Permisos de la IA">
      <div className="ai-perms-head">
        <strong>Permisos de la IA</strong>
        <button type="button" className="btn ghost icon" onClick={() => setOpen(false)} aria-label="Cerrar permisos" title="Volver al chat">
          <X size={14} />
        </button>
      </div>
      <p className="ai-perms-hint">Apaga las pistas que la IA no deba tocar. Tú puedes seguir editándolas.</p>
      <span className="section-title">La IA puede cambiar</span>
      {ordered.map((track) => (
        <Toggle
          key={track.id}
          label={track.name}
          checked={!track.aiLock}
          onChange={(allowed) => actions.setAiProtection({ trackId: track.id }, !allowed)}
        />
      ))}
      {clips.length > 0 && (
        <>
          <span className="section-title">Clips protegidos</span>
          {clips.map(({ clip, track }) => (
            <div key={clip.id} className="ai-perms-clip">
              <span className="ai-perms-name" title={clip.name}>
                {clip.name} <em>en {track.name}</em>
              </span>
              <button type="button" className="btn ghost" onClick={() => actions.setAiProtection({ clipIds: [clip.id] }, false)}>
                Permitir
              </button>
            </div>
          ))}
        </>
      )}
      <p className="ai-perms-hint">Para proteger un solo clip: clic derecho en él y «Proteger de la IA».</p>
    </div>
  )

  return { open, button, panel }
}
