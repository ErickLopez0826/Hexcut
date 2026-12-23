/** Todo lo que tiene encima el clip seleccionado, para verlo, ajustarlo o quitarlo. */
import { ArrowLeftRight, Crop, Palette, Play, Sparkles, Wand2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { ENTRANCES, LOOPS } from '../../core/catalog/animations.ts'
import { effectName } from '../../core/catalog/effects.ts'
import { filterRecipe } from '../../core/catalog/filters.ts'
import { transitionName } from '../../core/catalog/transitions.ts'
import { defaultCrop, type Clip } from '../../core/model.ts'
import { run, setUi, type UiState } from '../app.ts'
import { SplitAudioButton } from './SplitAudioButton.tsx'

let drag = 0

function Row({
  icon,
  label,
  onOpen,
  onRemove,
  amount
}: {
  icon: ReactNode
  label: string
  onOpen?: () => void
  onRemove: () => void
  amount?: { value: number; min: number; max: number; step: number; text: string; set(value: number, key: string): void }
}) {
  return (
    <li className="applied-row chamfer">
      <div className="applied-head">
        {icon}
        <button type="button" className="applied-name" onClick={onOpen} disabled={!onOpen} title={onOpen ? 'Cambiar' : label}>
          {label}
        </button>
        <button type="button" className="btn ghost icon applied-remove" title={`Quitar ${label}`} aria-label={`Quitar ${label}`} onClick={onRemove}>
          <X size={13} />
        </button>
      </div>
      {amount && (
        <div className="applied-amount">
          <input
            type="range"
            aria-label={`Intensidad de ${label}`}
            min={amount.min}
            max={amount.max}
            step={amount.step}
            value={amount.value}
            onPointerDown={() => drag++}
            onChange={(e) => amount.set(Number(e.target.value), `applied:${label}:${drag}`)}
          />
          <output>{amount.text}</output>
        </div>
      )}
    </li>
  )
}

export function Applied({ clip, clipIds, splittable }: { clip: Clip; clipIds: string[]; splittable: boolean }) {
  const update = (patch: Record<string, unknown>, mergeKey?: string) =>
    void run('clip.update', { clipIds, ...patch }, mergeKey ? { mergeKey } : undefined)
  const library = (leftTab: UiState['leftTab']) => () => setUi({ leftTab })
  const percent = (v: number) => `${Math.round(v * 100)}%`
  const animationName = (id: string) => [...ENTRANCES, ...LOOPS].find((a) => a.id === id)?.name ?? id

  const rows: ReactNode[] = []
  if (clip.filter !== 'none') {
    rows.push(
      <Row
        key="filter"
        icon={<Palette size={14} />}
        label={`Filtro: ${filterRecipe(clip.filter).name}`}
        onOpen={library('filters')}
        onRemove={() => update({ filter: 'none' })}
        amount={{ value: clip.filterAmount, min: 0, max: 1, step: 0.01, text: percent(clip.filterAmount), set: (filterAmount, key) => update({ filterAmount }, key) }}
      />
    )
  }
  if (clip.transition) {
    const { type, duration } = clip.transition
    rows.push(
      <Row
        key="transition"
        icon={<ArrowLeftRight size={14} />}
        label={`Transición: ${transitionName(type)}`}
        onOpen={library('transitions')}
        onRemove={() => update({ transition: null })}
        amount={{ value: duration, min: 0.1, max: 3, step: 0.05, text: `${duration.toFixed(2)} s`, set: (d, key) => update({ transition: { type, duration: d } }, key) }}
      />
    )
  }
  clip.effects.forEach((effect) => {
    rows.push(
      <Row
        key={effect.type}
        icon={<Sparkles size={14} />}
        label={effectName(effect.type)}
        onOpen={library('effects')}
        onRemove={() => update({ removeEffect: effect.type })}
        amount={{
          value: effect.amount,
          min: 0,
          max: 1,
          step: 0.01,
          text: percent(effect.amount),
          set: (amount, key) => update({ addEffect: { type: effect.type, amount } }, key)
        }}
      />
    )
  })
  for (const [slot, title] of [['in', 'Entrada'], ['out', 'Salida'], ['loop', 'Bucle']] as const) {
    const id = clip.animation?.[slot]
    if (!id) continue
    rows.push(
      <Row
        key={slot}
        icon={<Play size={14} />}
        label={`${title}: ${animationName(id)}`}
        onOpen={library('text')}
        onRemove={() => update({ animation: { [slot]: null } })}
      />
    )
  }
  if (Object.values(clip.crop).some(Boolean)) {
    rows.push(<Row key="crop" icon={<Crop size={14} />} label="Recorte de imagen" onOpen={() => setUi({ cropClipId: clip.id })} onRemove={() => update({ crop: defaultCrop() })} />)
  }
  if (clip.chroma) {
    rows.push(<Row key="chroma" icon={<Wand2 size={14} />} label="Pantalla verde" onRemove={() => update({ chroma: null })} />)
  }

  const media = clip.kind === 'video' || clip.kind === 'image'
  return (
    <>
      {/* En una sola fila: en la ventana mínima no hay sitio para apilar botones. */}
      {(media || splittable) && (
        <div className="applied-actions">
          {media && (
            <button type="button" className="btn" title="Elige con el ratón qué parte de la imagen se ve" onClick={() => setUi({ cropClipId: clip.id })}>
              <Crop size={14} /> Recortar
            </button>
          )}
          {splittable && <SplitAudioButton clipId={clip.id} />}
        </div>
      )}
      {clip.kind !== 'audio' && (
        <section className="insp-section">
          <div className="insp-section-head">
            <span className="section-title">Aplicado a este clip</span>
          </div>
          {rows.length ? (
            <ul className="applied-list">{rows}</ul>
          ) : (
            <p className="applied-empty">Nada todavía. Elige filtros, efectos o transiciones en la biblioteca de la izquierda.</p>
          )}
        </section>
      )}
    </>
  )
}
