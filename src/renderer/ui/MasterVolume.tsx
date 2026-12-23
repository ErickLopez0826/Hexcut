/** Volumen general: sube o baja todo el video a la vez, en la vista previa y al exportar. */
import { Volume1, Volume2, VolumeX } from 'lucide-react'
import { useRef } from 'react'
import { run, useProject } from '../app.ts'
import { Tip } from './Tip.tsx'

export function MasterVolume() {
  const volume = useProject().settings.volume
  const percent = Math.round(volume * 100)
  const gesture = useRef(0)
  const Icon = percent === 0 ? VolumeX : percent < 60 ? Volume1 : Volume2

  const set = (value: number) =>
    run('project.settings', { volume: value }, { mergeKey: `volumen:${gesture.current}`, label: 'Volumen general' })

  return (
    <Tip title="Volumen general" text="Sube o baja todo el video a la vez, sin tocar cada clip. Doble clic: volver a 100 %." below>
      <div className={`tl-master ${percent === 100 ? '' : 'changed'}`}>
        <Icon size={14} aria-hidden="true" />
        <span className="tl-master-label">Volumen general</span>
        <input
          type="range"
          className="tl-zoom-slider"
          min={0}
          max={200}
          step={1}
          value={percent}
          aria-label="Volumen general"
          aria-valuetext={`${percent} %`}
          // Cada arrastre es un solo paso de deshacer.
          onPointerDown={() => gesture.current++}
          onChange={(e) => {
            const next = Number(e.target.value)
            // Imán en 100 %, el volumen original.
            set((Math.abs(next - 100) <= 3 ? 100 : next) / 100)
          }}
          onPointerUp={(e) => e.currentTarget.blur()}
          onDoubleClick={() => {
            gesture.current++
            set(1)
          }}
        />
        <span className="tl-master-value">{percent} %</span>
      </div>
    </Tip>
  )
}
