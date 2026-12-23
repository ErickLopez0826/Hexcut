import { Move, Plus, RotateCcw, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { EPS, type Clip, type Easing } from '../../core/model.ts'
import { MOTION_PROPS, motionPoints, poseAt, type MotionProp } from '../../core/motion.ts'
import { run, seek, usePlayer, useProject } from '../app.ts'
import { Select, type SelectOption } from './controls/Select.tsx'
import './motion.css'

let motionGestureCounter = 0

const EASING_OPTIONS: readonly SelectOption[] = [
  { value: 'ease', label: 'Suave', hint: 'Arranca y frena' },
  { value: 'linear', label: 'Constante', hint: 'Misma velocidad' },
  { value: 'easeIn', label: 'Acelera', hint: 'Empieza despacio' },
  { value: 'easeOut', label: 'Frena', hint: 'Termina despacio' },
  { value: 'hold', label: 'Salta', hint: 'Cambia de golpe' }
]

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

const roundTo = (value: number, decimals: number) => {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

const formatNum = (value: number, decimals: number) =>
  decimals > 0 ? roundTo(value, decimals).toString() : String(Math.round(value))

const formatSeconds = (seconds: number) => `${seconds.toFixed(2)} s`

interface NumberFieldProps {
  label: string
  unit: string
  value: number
  min: number
  max: number
  step: number
  decimals?: number
  title?: string
  layout?: 'inline' | 'stacked'
  onChange: (value: number, mergeKey?: string) => void
}

function NumberField({
  label,
  unit,
  value,
  min,
  max,
  step,
  decimals = 0,
  title,
  layout = 'stacked',
  onChange
}: NumberFieldProps) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const keyRef = useRef('')
  const skipBlurRef = useRef(false)
  const scrubRef = useRef<{
    pointerId: number
    startX: number
    origin: number
    moved: boolean
    key: string
  } | null>(null)

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  const nextKey = () => {
    const key = `motion-num:${id}:${++motionGestureCounter}`
    keyRef.current = key
    return key
  }

  const commit = (raw: string, mergeKey?: string) => {
    const parsed = Number(raw.trim().replace(',', '.'))
    if (!Number.isFinite(parsed)) return
    const next = clamp(roundTo(parsed, decimals), min, max)
    if (Math.abs(next - value) >= 10 ** -(decimals + 2)) {
      onChange(next, mergeKey)
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit(draft, keyRef.current || nextKey())
      skipBlurRef.current = true
      setEditing(false)
      e.currentTarget.blur()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      skipBlurRef.current = true
      setEditing(false)
      e.currentTarget.blur()
      return
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      const parsed = Number(draft.trim().replace(',', '.'))
      const base = Number.isFinite(parsed) ? parsed : value
      const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)
      const next = clamp(roundTo(base + delta, decimals), min, max)
      setDraft(formatNum(next, decimals))
      onChange(next, keyRef.current || nextKey())
    }
  }

  const handleLabelDown = (e: ReactPointerEvent<HTMLLabelElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    scrubRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      origin: value,
      moved: false,
      key: nextKey()
    }
  }

  const handleLabelMove = (e: ReactPointerEvent<HTMLLabelElement>) => {
    const scrub = scrubRef.current
    if (!scrub || scrub.pointerId !== e.pointerId) return
    const dx = e.clientX - scrub.startX
    if (!scrub.moved && Math.abs(dx) < 3) return
    scrub.moved = true
    const speed = e.shiftKey ? step * 5 : step
    const next = clamp(roundTo(scrub.origin + Math.round(dx / 3) * speed, decimals), min, max)
    onChange(next, scrub.key)
  }

  const handleLabelUp = (e: ReactPointerEvent<HTMLLabelElement>) => {
    const scrub = scrubRef.current
    if (!scrub || scrub.pointerId !== e.pointerId) return
    scrubRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (!scrub.moved) inputRef.current?.focus()
  }

  const wrapperClass = layout === 'inline' ? 'motion-dur-row' : 'motion-pose-cell'

  return (
    <div className={wrapperClass} title={title}>
      <label
        htmlFor={id}
        onPointerDown={handleLabelDown}
        onPointerMove={handleLabelMove}
        onPointerUp={handleLabelUp}
        onPointerCancel={handleLabelUp}
      >
        {label}
      </label>
      <div className="motion-num chamfer">
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="decimal"
          aria-label={`${label} (${unit})`}
          value={editing ? draft : formatNum(value, decimals)}
          onFocus={(e) => {
            skipBlurRef.current = false
            nextKey()
            setEditing(true)
            setDraft(formatNum(value, decimals))
            e.currentTarget.select()
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (skipBlurRef.current) {
              skipBlurRef.current = false
              return
            }
            if (editing) {
              commit(draft, keyRef.current || undefined)
              setEditing(false)
            }
          }}
          onKeyDown={handleKeyDown}
        />
        <span className="motion-num-unit" aria-hidden="true">
          {unit}
        </span>
      </div>
    </div>
  )
}

export function MotionSection({ clip }: { clip: Clip }) {
  const project = useProject()
  const { time } = usePlayer()
  const [durationPref, setDurationPref] = useState(2)
  const durationPrefRef = useRef(2)

  const updateDurationPref = (next: number) => {
    durationPrefRef.current = next
    setDurationPref(next)
  }

  useEffect(() => {
    durationPrefRef.current = 2
    setDurationPref(2)
  }, [clip.id])

  const fps = project.settings.fps
  const frame = 1 / fps
  const lastVisible = Math.max(0, clip.duration - frame)

  const rawLocal = time - clip.start
  const inside = rawLocal >= -EPS && rawLocal < clip.duration - EPS
  const nearClip = rawLocal >= -EPS && rawLocal <= clip.duration + EPS
  const local = clamp(rawLocal, 0, clip.duration)

  // If the playhead is outside the clip, a new motion starts at 0.
  const startLocal = inside ? Math.min(Math.max(0, rawLocal), lastVisible) : 0
  const remaining = Math.max(frame, clip.duration - startLocal)
  const maxDuration = Math.max(0.05, roundTo(remaining, 2))
  const effectiveDuration = clamp(durationPref, 0.05, maxDuration)

  const points = motionPoints(clip)
  const animated = points.length > 0

  let activeIndex = -1
  if (nearClip) {
    let bestDist = frame * 1.5
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(points[i]!.time - local)
      if (dist < bestDist) {
        bestDist = dist
        activeIndex = i
      }
    }
  }
  const activePoint = activeIndex >= 0 ? points[activeIndex]! : null
  const poseTime = activePoint ? activePoint.time : local
  const pose = activePoint ?? poseAt(clip, local)

  const seekToLocal = (targetLocal: number) => {
    seek(clip.start + Math.min(Math.max(0, targetLocal), lastVisible))
  }

  const addMotion = () => {
    const snap = (t: number) => Math.round(t * fps) / fps
    const start = Math.min(snap(startLocal), lastVisible)
    const wanted = clamp(durationPrefRef.current, 0.05, maxDuration)
    const duration = Math.max(0.05, Math.min(wanted, Math.max(0.05, clip.duration - start)))
    const end = Math.min(snap(start + duration), clip.duration)
    const result = run('clip.animate', {
      clipId: clip.id,
      start,
      duration,
      to: poseAt(clip, start)
    })
    if (result) {
      seekToLocal(end)
    }
  }

  const updatePose = (prop: MotionProp, value: number, mergeKey?: string) => {
    run(
      'clip.pose',
      { clipId: clip.id, time: poseTime, [prop]: value },
      mergeKey ? { mergeKey, label: 'Ajustar punto de movimiento' } : { label: 'Ajustar punto de movimiento' }
    )
  }

  const clearMotion = () => {
    const mergeKey = `motion:clear:${clip.id}:${++motionGestureCounter}`
    for (const prop of MOTION_PROPS) {
      if (clip.keyframes[prop]?.length) {
        run(
          'clip.keyframes',
          { clipId: clip.id, property: prop, points: [] },
          { mergeKey, label: 'Quitar movimiento' }
        )
      }
    }
  }

  if (!animated) {
    return (
      <div className="motion">
        <p className="motion-hint">
          Pon el cursor donde empieza, elige cuánto dura, pulsa «Añadir movimiento» y arrastra el elemento en la vista previa hasta el destino.
        </p>

        <NumberField
          layout="inline"
          label="Duración"
          unit="s"
          value={effectiveDuration}
          min={0.05}
          max={maxDuration}
          step={0.1}
          decimals={2}
          title="Cuánto dura el movimiento en segundos, limitado a lo que queda del clip"
          onChange={updateDurationPref}
        />

        <button
          type="button"
          className="btn primary motion-primary"
          title="Crea el movimiento desde el cursor y coloca el cabezal en el destino"
          onClick={addMotion}
        >
          <Move size={14} /> Añadir movimiento
        </button>
      </div>
    )
  }

  const canAddAnother = !inside || clip.duration - startLocal >= Math.max(frame * 1.5, 0.05) - EPS

  return (
    <div className="motion">
      <ul className="motion-points" aria-label="Puntos de movimiento">
        {points.map((point, index) => {
          const isActive = index === activeIndex
          const isLast = index === points.length - 1
          return (
            <li key={`${index}-${point.time.toFixed(4)}`} className={`motion-point chamfer${isActive ? ' is-active' : ''}`}>
              <button
                type="button"
                className="motion-point-jump"
                title={`Ir al punto ${index + 1} (${formatSeconds(point.time)})`}
                onClick={() => seekToLocal(point.time)}
              >
                <span className="motion-point-badge hexagon">{index + 1}</span>
                <span className="motion-point-time">{formatSeconds(point.time)}</span>
              </button>

              {!isLast ? (
                <Select
                  className="motion-point-easing"
                  ariaLabel={`Curva desde el punto ${index + 1}`}
                  title="Cómo cambia el movimiento hasta el siguiente punto"
                  value={point.easing}
                  options={EASING_OPTIONS}
                  onChange={(value) =>
                    run('clip.motionPoint', {
                      clipId: clip.id,
                      time: point.time,
                      easing: value as Easing
                    })
                  }
                />
              ) : (
                <span className="motion-point-end">Destino</span>
              )}

              <button
                type="button"
                className="btn ghost icon danger motion-point-remove"
                title={`Quitar punto ${index + 1}`}
                aria-label={`Quitar punto ${index + 1}`}
                onClick={() =>
                  run('clip.motionPoint', {
                    clipId: clip.id,
                    time: point.time,
                    remove: true
                  })
                }
              >
                <X size={13} />
              </button>
            </li>
          )
        })}
      </ul>

      <div className="motion-pose-box chamfer">
        <div className="motion-pose-head">
          <strong>{activePoint ? `Punto ${activeIndex + 1}` : 'En el cursor'}</strong>
          <span>{formatSeconds(poseTime)}</span>
        </div>

        <div className="motion-pose-grid">
          <NumberField
            label="X"
            unit="%"
            value={pose.x * 100}
            min={-300}
            max={300}
            step={1}
            title="Posición horizontal en porcentaje del ancho (0 % = centro)"
            onChange={(v, key) => updatePose('x', clamp(v / 100, -3, 3), key)}
          />
          <NumberField
            label="Y"
            unit="%"
            value={pose.y * 100}
            min={-300}
            max={300}
            step={1}
            title="Posición vertical en porcentaje del alto (0 % = centro)"
            onChange={(v, key) => updatePose('y', clamp(v / 100, -3, 3), key)}
          />
          <NumberField
            label="Tamaño"
            unit="%"
            value={pose.scale * 100}
            min={5}
            max={2000}
            step={1}
            title="Escala del elemento en este instante"
            onChange={(v, key) => updatePose('scale', clamp(v / 100, 0.05, 20), key)}
          />
          <NumberField
            label="Giro"
            unit="°"
            value={pose.rotation}
            min={-3600}
            max={3600}
            step={1}
            title="Rotación en grados en este instante"
            onChange={(v, key) => updatePose('rotation', clamp(v, -3600, 3600), key)}
          />
        </div>
      </div>

      <NumberField
        layout="inline"
        label="Duración"
        unit="s"
        value={effectiveDuration}
        min={0.05}
        max={maxDuration}
        step={0.1}
        decimals={2}
        title="Cuánto durará el siguiente tramo de movimiento"
        onChange={updateDurationPref}
      />

      <div className="motion-actions">
        <button
          type="button"
          className="btn"
          disabled={!canAddAnother}
          title={
            canAddAnother
              ? 'Encadena otro movimiento desde la posición actual del cursor'
              : 'Mueve el cursor antes del final del clip para añadir otro movimiento'
          }
          onClick={addMotion}
        >
          <Plus size={13} /> Añadir otro movimiento desde aquí
        </button>

        <button
          type="button"
          className="btn ghost danger"
          title="Quita todos los puntos de movimiento de este clip"
          onClick={clearMotion}
        >
          <RotateCcw size={13} /> Quitar movimiento
        </button>
      </div>
    </div>
  )
}
