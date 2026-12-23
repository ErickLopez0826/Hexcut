/** Decide si la IA puede cambiar los clips seleccionados. */
import { ShieldCheck, ShieldOff } from 'lucide-react'
import type { Clip } from '../../core/model.ts'
import { actions, useProject } from '../app.ts'

export function ProtectButton({ clips }: { clips: Clip[] }) {
  const tracks = useProject().tracks
  const ids = clips.map((c) => c.id)
  // Si toda su pista está protegida, se quita desde la pista.
  const byTrack = tracks.some((t) => t.aiLock && t.clips.some((c) => ids.includes(c.id)))
  const locked = byTrack || clips.every((c) => c.aiLock)
  const title = byTrack
    ? 'Su pista está protegida de la IA. Quítalo desde el nombre de la pista'
    : locked
      ? 'Protegido de la IA. Pulsa para permitir que lo cambie'
      : 'La IA puede cambiarlo. Pulsa para protegerlo'
  return (
    <button
      type="button"
      className={`btn ghost icon${locked ? ' protected' : ''}`}
      aria-label={locked ? 'Permitir que la IA lo cambie' : 'Proteger de la IA'}
      aria-pressed={locked}
      title={title}
      disabled={byTrack}
      onClick={() => actions.setAiProtection({ clipIds: ids }, !locked)}
    >
      {locked ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}
    </button>
  )
}
