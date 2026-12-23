/** Quitar el fondo de imágenes, desde el panel de propiedades. */
import { Eraser, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Asset, Clip } from '../../core/model.ts'
import type { CutoutQuality, CutoutStatus } from '../../shared/ipc.ts'
import { actions, bridge, useProject, useUi } from '../app.ts'
import './cutout.css'

const OPTIONS: { id: CutoutQuality; label: string; title: string }[] = [
  { id: 'fast', label: 'Rápida', title: 'Un par de segundos. Basta para objetos con bordes claros' },
  { id: 'best', label: 'Máxima', title: 'Recorta mucho mejor pelo y bordes finos. Tarda más y usa unos 7 GB de memoria' }
]

export function CutoutSection({ clips }: { clips: Clip[] }) {
  const project = useProject()
  const busy = useUi((s) => s.busy)
  const [status, setStatus] = useState<CutoutStatus | null>(null)
  const [quality, setQuality] = useState<CutoutQuality | null>(null)

  useEffect(() => {
    void bridge.cutoutStatus().then(setStatus)
  }, [busy])

  const assetOf = (clip: Clip): Asset | undefined => project.assets.find((a) => a.id === clip.assetId)
  const cut = clips.filter((c) => assetOf(c)?.cutoutOf)
  const chosen = quality ?? status?.recommended ?? 'fast'
  const download = status?.downloadBytes[chosen] ?? 0

  return (
    <div className="cutout">
      <button
        type="button"
        className="btn primary cutout-run"
        disabled={busy !== null || status === null}
        onClick={() => void actions.removeBackground(clips.map((c) => c.id), chosen)}
      >
        <Eraser size={14} /> {cut.length === clips.length ? 'Repetir el recorte' : 'Quitar fondo'}
      </button>

      <div className="cutout-quality" role="radiogroup" aria-label="Calidad del recorte">
        <span>Calidad</span>
        {OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={chosen === option.id}
            className={`btn ghost ${chosen === option.id ? 'active' : ''}`}
            title={option.title}
            onClick={() => setQuality(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <p className="cutout-hint">
        {download > 0
          ? `La primera vez descarga ${Math.round(download / 1e6)} MB. Después funciona sin internet.`
          : 'Se hace en tu equipo: la imagen no se envía a ningún sitio.'}
      </p>

      {cut.length > 0 && (
        <button type="button" className="btn ghost cutout-restore" onClick={() => actions.restoreBackground(cut.map((c) => c.id))}>
          <Undo2 size={13} /> Recuperar el fondo
        </button>
      )}
    </div>
  )
}
