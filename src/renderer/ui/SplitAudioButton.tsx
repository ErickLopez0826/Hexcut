/** Divide el sonido del clip seleccionado, desde el panel de propiedades. */
import { AudioLines } from 'lucide-react'
import { actions, useUi } from '../app.ts'

export function SplitAudioButton({ clipId }: { clipId: string }) {
  const busy = useUi((s) => s.busy)
  return (
    <button
      type="button"
      className="btn"
      disabled={busy !== null}
      title="Pone las voces en una pista y la música, el ruido o el juego en otra, y silencia el original"
      onClick={() => void actions.separateAudio(clipId)}
    >
      <AudioLines size={14} /> Separar voces
    </button>
  )
}
