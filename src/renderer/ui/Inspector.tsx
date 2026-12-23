import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronRight,
  Italic,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import {
  FORMATS,
  defaultColor,
  defaultTransform,
  findClip,
  type Clip,
  type FormatId,
  type KeyframeProp,
  type Project
} from '../../core/model.ts'
import { FONTS } from '../../core/catalog/text.ts'
import { MOTION_PROPS, motionPoints, poseAt, type MotionProp, type Pose } from '../../core/motion.ts'
import { run, usePlayer, useProject, useUi } from '../app.ts'
import { Applied } from './Applied.tsx'
import { CutoutSection } from './CutoutSection.tsx'
import { MotionSection } from './MotionSection.tsx'
import { AiBadge, aiSummary } from './AiMark.tsx'
import { ProtectButton } from './ProtectButton.tsx'
import { ColorPicker } from './controls/ColorPicker.tsx'
import { Select } from './controls/Select.tsx'
import { Toggle } from './controls/Toggle.tsx'
import { FORMAT_SELECT_OPTIONS } from './controls/format.tsx'
import './inspector.css'

let dragCounter = 0

const FPS_OPTIONS = [24, 25, 30, 50, 60] as const

const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2, 4] as const

const KIND_LABELS: Record<Clip['kind'], string> = {
  video: 'Video',
  image: 'Imagen',
  audio: 'Audio',
  text: 'Texto'
}

const FIT_OPTIONS: { id: Clip['fit']; label: string; title: string }[] = [
  { id: 'contain', label: 'Ajustar', title: 'Muestra todo el clip dentro de la pantalla sin recortar' },
  { id: 'cover', label: 'Rellenar', title: 'Llena toda la pantalla recortando los bordes sobrantes' },
  { id: 'blur', label: 'Fondo difuminado', title: 'Rellena las franjas vacías con una copia borrosa' }
]

const VISUAL_KEYFRAME_PROPS: KeyframeProp[] = ['x', 'y', 'scale', 'rotation', 'opacity']

function Section({
  title,
  defaultOpen = true,
  onReset,
  resetTitle,
  children
}: {
  title: string
  defaultOpen?: boolean
  onReset?: () => void
  resetTitle?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <section className="insp-section">
      <div className="insp-section-head">
        <button
          type="button"
          className="insp-section-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{title}</span>
        </button>
        {onReset && (
          <button
            type="button"
            className="btn ghost icon insp-reset"
            title={resetTitle ?? 'Restablecer valores'}
            aria-label={resetTitle ?? 'Restablecer valores'}
            onClick={onReset}
          >
            <RotateCcw size={13} />
          </button>
        )}
      </div>
      {open && <div className="insp-section-body">{children}</div>}
    </section>
  )
}

function Slider({
  label,
  title,
  value,
  defaultValue,
  min,
  max,
  step,
  format,
  clipId,
  prop,
  onChange
}: {
  label: string
  title: string
  value: number
  defaultValue: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  clipId: string
  prop: string
  onChange: (value: number, mergeKey?: string) => void
}) {
  const dragIdRef = useRef(0)

  return (
    <div className="field" title={title}>
      <label>{label}</label>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        title={`${title} (doble clic para restablecer)`}
        onPointerDown={() => {
          dragIdRef.current = ++dragCounter
        }}
        onKeyDown={() => {
          dragIdRef.current = ++dragCounter
        }}
        onChange={(e) => {
          const next = Number(e.target.value)
          onChange(next, `inspector:${clipId}:${prop}:${dragIdRef.current}`)
        }}
        onDoubleClick={() => onChange(defaultValue)}
      />
      <output>{format(value)}</output>
    </div>
  )
}

/** El mayor número de fotogramas por segundo entre los videos que están en la línea de tiempo. */
function usedVideoFps(project: Project) {
  const used = new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.assetId)))
  return Math.round(Math.max(0, ...project.assets.filter((a) => a.kind === 'video' && used.has(a.id)).map((a) => a.fps)))
}

function ProjectSettings() {
  const project = useProject()
  const { format, width, height, fps, background } = project.settings
  const sourceFps = usedVideoFps(project)
  const fpsList = FPS_OPTIONS.includes(fps as (typeof FPS_OPTIONS)[number])
    ? [...FPS_OPTIONS]
    : [...FPS_OPTIONS, fps].sort((a, b) => a - b)

  return (
    <div className="panel-body inspector rise">
      <div className="insp-header">
        <span className="insp-title">Ajustes del proyecto</span>
      </div>

      <div className="insp-row-split" title="Tamaño y orientación del video final">
        <label htmlFor="proj-format">Formato</label>
        <Select
          id="proj-format"
          ariaLabel="Formato del video"
          value={format}
          options={FORMAT_SELECT_OPTIONS}
          onChange={(value) => {
            const next = value as FormatId
            const vertical = FORMATS[next].height > FORMATS[next].width
            run('project.settings', { format: next, fit: vertical ? 'blur' : 'contain' })
          }}
        />
      </div>

      <div className="insp-row-split" title="Resolución en píxeles del proyecto actual">
        <label>Resolución</label>
        <span className="insp-meta-note">
          {width} × {height} px
        </span>
      </div>

      <div className="insp-row-split" title="Cuántas imágenes por segundo tendrá el video">
        <label htmlFor="proj-fps">Imágenes/s</label>
        <Select
          id="proj-fps"
          ariaLabel="Imágenes por segundo"
          value={String(fps)}
          options={fpsList.map((n) => ({ value: String(n), label: `${n} fps` }))}
          onChange={(value) => run('project.settings', { fps: Number(value) })}
        />
      </div>
      {sourceFps > 0 && fps > sourceFps && (
        <p className="insp-note">
          Tus videos son de {sourceFps} fps: subir de ahí solo suaviza textos, zooms y transiciones.
        </p>
      )}

      <div className="insp-row-split" title="Color que se ve cuando no hay ningún video o imagen">
        <label htmlFor="proj-bg">Fondo</label>
        <ColorPicker
          id="proj-bg"
          ariaLabel="Color de fondo del proyecto"
          value={background}
          onChange={(next, mergeKey) =>
            run('project.settings', { background: next }, mergeKey ? { mergeKey } : undefined)
          }
        />
      </div>

      <p className="empty">
        Selecciona un clip en la línea de tiempo para cambiar su posición, color, sonido o texto.
      </p>
    </div>
  )
}

export function Inspector() {
  const project = useProject()
  const { time } = usePlayer()
  const selection = useUi((s) => s.selection)
  const textDragRef = useRef(0)

  // Los de audio van al final: así las propiedades que se muestran son las del que se ve.
  const selectedClips = selection
    .map((id) => findClip(project, id)?.clip)
    .filter((c): c is Clip => Boolean(c))
    .sort((a, b) => Number(a.kind === 'audio') - Number(b.kind === 'audio'))

  if (selectedClips.length === 0) {
    return <ProjectSettings />
  }

  const clip = selectedClips[0]!
  const clipIds = selectedClips.map((c) => c.id)
  const textClipIds = selectedClips.filter((c) => c.kind === 'text').map((c) => c.id)
  const speedClips = selectedClips.filter((c) => c.kind === 'video' || c.kind === 'audio')
  const visualClips = selectedClips.filter(
    (c) => c.kind === 'video' || c.kind === 'image' || c.kind === 'text'
  )

  const asset = clip.assetId ? project.assets.find((a) => a.id === clip.assetId) : undefined
  const isVisual = clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'text'
  const isMediaVisual = clip.kind === 'video' || clip.kind === 'image'
  const isText = clip.kind === 'text' && clip.text !== null
  const hasAudio = clip.kind === 'audio' || (clip.kind === 'video' && Boolean(asset?.hasAudio))
  const hasSpeed = clip.kind === 'video' || clip.kind === 'audio'

  const update = (patch: Record<string, unknown>, mergeKey?: string) => {
    run('clip.update', { clipIds, ...patch }, mergeKey ? { mergeKey } : undefined)
  }

  const frame = 1 / project.settings.fps
  const poseTimeOf = (target: Clip) => {
    const local = Math.max(0, Math.min(target.duration, time - target.start))
    const near = motionPoints(target).find((point) => Math.abs(point.time - local) < frame * 1.5)
    return near ? near.time : local
  }
  const currentPose = poseAt(clip, poseTimeOf(clip))

  const setMotionProp = (prop: MotionProp, value: number, mergeKey?: string) => {
    const animated = visualClips.filter((c) => Boolean(c.keyframes[prop]?.length))
    const plainIds = visualClips.filter((c) => !c.keyframes[prop]?.length).map((c) => c.id)
    const key =
      mergeKey ??
      (animated.length + (plainIds.length ? 1 : 0) > 1 ? `inspector:${prop}:${++dragCounter}` : undefined)
    const opts = key ? { mergeKey: key } : undefined
    if (plainIds.length) {
      run('clip.update', { clipIds: plainIds, transform: { [prop]: value } }, opts)
    }
    for (const target of animated) {
      run('clip.pose', { clipId: target.id, time: poseTimeOf(target), [prop]: value }, opts)
    }
  }

  const resetTransform = () => {
    const defaults = defaultTransform()
    const key = `inspector:reset-transform:${++dragCounter}`
    const opts = { mergeKey: key, label: 'Restablecer posición y tamaño' }
    run('clip.update', { clipIds, transform: defaults }, opts)
    for (const target of visualClips) {
      const patch: Partial<Pose> = {}
      for (const prop of MOTION_PROPS) {
        if (target.keyframes[prop]?.length) patch[prop] = defaults[prop]
      }
      if (Object.keys(patch).length) {
        run('clip.pose', { clipId: target.id, time: poseTimeOf(target), ...patch }, opts)
      }
    }
  }

  const updateText = (patch: Record<string, unknown>, mergeKey?: string) => {
    if (!textClipIds.length) return
    run('clip.update', { clipIds: textClipIds, text: patch }, mergeKey ? { mergeKey } : undefined)
  }

  const setSpeed = (speed: number, mergeKey?: string) => {
    const key = mergeKey ?? (speedClips.length > 1 ? `inspector:speed:${++dragCounter}` : undefined)
    for (const target of speedClips) {
      run('clip.speed', { clipId: target.id, speed }, key ? { mergeKey: key } : undefined)
    }
  }

  const applyAnimation = (kind: 'zoom-in' | 'zoom-out' | 'slide-left' | 'fade-in' | 'clear') => {
    const key = `inspector:anim:${++dragCounter}`
    for (const target of visualClips) {
      if (kind === 'clear') {
        for (const prop of VISUAL_KEYFRAME_PROPS) {
          if (target.keyframes[prop]?.length) {
            run('clip.keyframes', { clipId: target.id, property: prop, points: [] }, { mergeKey: key })
          }
        }
      } else if (kind === 'zoom-in') {
        run(
          'clip.keyframes',
          {
            clipId: target.id,
            property: 'scale',
            points: [
              { time: 0, value: 1, easing: 'linear' },
              { time: target.duration, value: 1.15, easing: 'linear' }
            ]
          },
          { mergeKey: key }
        )
      } else if (kind === 'zoom-out') {
        run(
          'clip.keyframes',
          {
            clipId: target.id,
            property: 'scale',
            points: [
              { time: 0, value: 1.15, easing: 'linear' },
              { time: target.duration, value: 1, easing: 'linear' }
            ]
          },
          { mergeKey: key }
        )
      } else if (kind === 'slide-left') {
        run(
          'clip.keyframes',
          {
            clipId: target.id,
            property: 'x',
            points: [
              { time: 0, value: -1, easing: 'easeOut' },
              { time: Math.min(0.8, target.duration), value: 0, easing: 'linear' }
            ]
          },
          { mergeKey: key }
        )
      } else if (kind === 'fade-in') {
        run(
          'clip.keyframes',
          {
            clipId: target.id,
            property: 'opacity',
            points: [
              { time: 0, value: 0, easing: 'easeOut' },
              { time: Math.min(0.8, target.duration), value: 1, easing: 'linear' }
            ]
          },
          { mergeKey: key }
        )
      }
    }
  }

  const hasAnimation = visualClips.some((target) =>
    VISUAL_KEYFRAME_PROPS.some((prop) => (target.keyframes[prop]?.length ?? 0) > 0)
  )

  const families = FONTS.map((f) => f.family)
  const fonts =
    isText && clip.text && !families.includes(clip.text.fontFamily) ? [clip.text.fontFamily, ...families] : families

  return (
    <div className="panel-body inspector">
      <div className="insp-header">
        <span className="insp-title" title={clip.name}>
          {selectedClips.length > 1 ? `${selectedClips.length} clips seleccionados` : clip.name}
        </span>
        <span className={`insp-badge chamfer ${clip.kind}`}>{KIND_LABELS[clip.kind]}</span>
        <ProtectButton clips={selectedClips} />
      </div>

      {selectedClips.length === 1 && clip.ai && (
        <p className="insp-ai">
          <AiBadge aspects={clip.ai} /> {aiSummary(clip.ai)}
        </p>
      )}

      <Applied clip={clip} clipIds={clipIds} splittable={hasAudio && selectedClips.length === 1} />

      {clip.kind === 'image' && (
        <Section title="Fondo" defaultOpen>
          <CutoutSection clips={selectedClips.filter((c) => c.kind === 'image')} />
        </Section>
      )}

      {isText && clip.text && (
        <Section title="Texto" defaultOpen>
          <textarea
            className="insp-textarea"
            aria-label="Contenido del texto"
            title="Escribe el texto que aparecerá en el video"
            value={clip.text.content}
            onFocus={() => {
              textDragRef.current = ++dragCounter
            }}
            onChange={(e) =>
              updateText(
                { content: e.target.value },
                `inspector:${clip.id}:text.content:${textDragRef.current}`
              )
            }
          />

          <div className="insp-row-split" title="Tipo de letra del texto">
            <label htmlFor="text-font">Fuente</label>
            <Select
              id="text-font"
              ariaLabel="Fuente del texto"
              value={clip.text.fontFamily}
              options={fonts.map((font) => ({
                value: font,
                label: font,
                style: { fontFamily: `"${font}", sans-serif` }
              }))}
              onChange={(fontFamily) => updateText({ fontFamily })}
            />
          </div>

          <Slider
            label="Tamaño"
            title="Tamaño de las letras"
            value={clip.text.fontSize}
            defaultValue={72}
            min={16}
            max={200}
            step={1}
            format={(v) => `${Math.round(v)} px`}
            clipId={clip.id}
            prop="text.fontSize"
            onChange={(fontSize, mergeKey) => updateText({ fontSize }, mergeKey)}
          />

          <div className="insp-row-split" title="Color principal de las letras">
            <label htmlFor="text-color">Color</label>
            <ColorPicker
              id="text-color"
              ariaLabel="Color del texto"
              value={clip.text.color}
              onChange={(color, mergeKey) => updateText({ color }, mergeKey)}
            />
          </div>

          <div className="insp-row-split" title="Estilo y alineación del texto">
            <label>Estilo</label>
            <div className="insp-row">
              <button
                type="button"
                className={`btn icon ${clip.text.bold ? 'active' : ''}`}
                title="Negrita"
                aria-label="Negrita"
                onClick={() => updateText({ bold: !clip.text!.bold })}
              >
                <Bold size={14} />
              </button>
              <button
                type="button"
                className={`btn icon ${clip.text.italic ? 'active' : ''}`}
                title="Cursiva"
                aria-label="Cursiva"
                onClick={() => updateText({ italic: !clip.text!.italic })}
              >
                <Italic size={14} />
              </button>
              <button
                type="button"
                className={`btn icon ${clip.text.align === 'left' ? 'active' : ''}`}
                title="Alinear a la izquierda"
                aria-label="Alinear a la izquierda"
                onClick={() => updateText({ align: 'left' })}
              >
                <AlignLeft size={14} />
              </button>
              <button
                type="button"
                className={`btn icon ${clip.text.align === 'center' ? 'active' : ''}`}
                title="Centrar texto"
                aria-label="Centrar texto"
                onClick={() => updateText({ align: 'center' })}
              >
                <AlignCenter size={14} />
              </button>
              <button
                type="button"
                className={`btn icon ${clip.text.align === 'right' ? 'active' : ''}`}
                title="Alinear a la derecha"
                aria-label="Alinear a la derecha"
                onClick={() => updateText({ align: 'right' })}
              >
                <AlignRight size={14} />
              </button>
            </div>
          </div>

          <div className="insp-row-toggle" title="Añade una caja de color detrás del texto">
            <Toggle
              label="Fondo"
              checked={clip.text.background !== null}
              onChange={(checked) => updateText({ background: checked ? '#14171d' : null })}
            />
            {clip.text.background !== null && (
              <ColorPicker
                ariaLabel="Color de fondo del texto"
                value={clip.text.background}
                onChange={(background, mergeKey) => updateText({ background }, mergeKey)}
              />
            )}
          </div>

          <div className="insp-row-toggle" title="Añade un borde alrededor de las letras">
            <Toggle
              label="Contorno"
              checked={clip.text.outline !== null}
              onChange={(checked) => updateText({ outline: checked ? '#000000' : null })}
            />
            {clip.text.outline !== null && (
              <ColorPicker
                ariaLabel="Color del contorno"
                value={clip.text.outline}
                onChange={(outline, mergeKey) => updateText({ outline }, mergeKey)}
              />
            )}
          </div>

          {clip.text.outline !== null && (
            <Slider
              label="Grosor"
              title="Grosor del contorno del texto"
              value={clip.text.outlineWidth}
              defaultValue={6}
              min={1}
              max={24}
              step={1}
              format={(v) => `${Math.round(v)} px`}
              clipId={clip.id}
              prop="text.outlineWidth"
              onChange={(outlineWidth, mergeKey) => updateText({ outlineWidth }, mergeKey)}
            />
          )}

          {([
            ['color2', 'Degradado', '#35e0b4', 'Mezcla el color principal con un segundo color'],
            ['glow', 'Resplandor', '#00e5ff', 'Añade un halo de luz alrededor de las letras']
          ] as const).map(([key, label, initial, title]) => (
            <div className="insp-row-toggle" title={title} key={key}>
              <Toggle
                label={label}
                checked={clip.text![key] !== null}
                onChange={(checked) => updateText({ [key]: checked ? initial : null })}
              />
              {clip.text![key] !== null && (
                <ColorPicker
                  ariaLabel={`Color de ${label.toLowerCase()}`}
                  value={clip.text![key]!}
                  onChange={(color, mergeKey) => updateText({ [key]: color }, mergeKey)}
                />
              )}
            </div>
          ))}

          <Slider
            label="Espaciado"
            title="Separación entre letras"
            value={clip.text.letterSpacing}
            defaultValue={0}
            min={-5}
            max={40}
            step={1}
            format={(v) => `${Math.round(v)} px`}
            clipId={clip.id}
            prop="text.letterSpacing"
            onChange={(letterSpacing, mergeKey) => updateText({ letterSpacing }, mergeKey)}
          />

          <Toggle
            label="Mayúsculas"
            title="Muestra todo el texto en mayúsculas"
            checked={clip.text.uppercase}
            onChange={(uppercase) => updateText({ uppercase })}
          />

          <Toggle
            label="Sombra"
            title="Proyecta una sombra suave detrás del texto"
            checked={clip.text.shadow}
            onChange={(shadow) => updateText({ shadow })}
          />
        </Section>
      )}

      {isVisual && (
        <Section
          title="Posición y tamaño"
          defaultOpen
          onReset={resetTransform}
          resetTitle="Restablecer posición, tamaño, rotación y opacidad"
        >
          <Slider
            label="Posición X"
            title="Mueve el clip a izquierda o derecha"
            value={currentPose.x}
            defaultValue={0}
            min={-1}
            max={1}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            clipId={clip.id}
            prop="transform.x"
            onChange={(x, mergeKey) => setMotionProp('x', x, mergeKey)}
          />
          <Slider
            label="Posición Y"
            title="Mueve el clip hacia arriba o abajo"
            value={currentPose.y}
            defaultValue={0}
            min={-1}
            max={1}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            clipId={clip.id}
            prop="transform.y"
            onChange={(y, mergeKey) => setMotionProp('y', y, mergeKey)}
          />
          <Slider
            label="Escala"
            title="Hace el clip más grande o más pequeño"
            value={currentPose.scale}
            defaultValue={1}
            min={0.1}
            max={4}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            clipId={clip.id}
            prop="transform.scale"
            onChange={(scale, mergeKey) => setMotionProp('scale', scale, mergeKey)}
          />
          <Slider
            label="Rotación"
            title="Gira el clip en grados"
            value={currentPose.rotation}
            defaultValue={0}
            min={-180}
            max={180}
            step={1}
            format={(v) => `${Math.round(v)}°`}
            clipId={clip.id}
            prop="transform.rotation"
            onChange={(rotation, mergeKey) => setMotionProp('rotation', rotation, mergeKey)}
          />
          <Slider
            label="Opacidad"
            title="Controla la transparencia del clip"
            value={clip.transform.opacity}
            defaultValue={1}
            min={0}
            max={1}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            clipId={clip.id}
            prop="transform.opacity"
            onChange={(opacity, mergeKey) => update({ transform: { opacity } }, mergeKey)}
          />

          {isMediaVisual && (
            <>
              <div className="insp-sublabel">
                <span className="section-title">Encaje</span>
              </div>
              <div className="insp-segmented" role="group" aria-label="Encaje">
                {FIT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`btn ${clip.fit === opt.id ? 'active' : ''}`}
                    title={opt.title}
                    onClick={() => update({ fit: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

            </>
          )}
        </Section>
      )}

      {isMediaVisual && (
        <Section
          title="Color"
          defaultOpen={false}
          onReset={() => update({ color: defaultColor() })}
          resetTitle="Restablecer ajustes de color"
        >
          <Slider
            label="Brillo"
            title="Aclara u oscurece la imagen"
            value={clip.color.brightness}
            defaultValue={0}
            min={-1}
            max={1}
            step={0.02}
            format={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`}
            clipId={clip.id}
            prop="color.brightness"
            onChange={(brightness, mergeKey) => update({ color: { brightness } }, mergeKey)}
          />
          <Slider
            label="Contraste"
            title="Aumenta o suaviza la diferencia entre luces y sombras"
            value={clip.color.contrast}
            defaultValue={0}
            min={-1}
            max={1}
            step={0.02}
            format={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`}
            clipId={clip.id}
            prop="color.contrast"
            onChange={(contrast, mergeKey) => update({ color: { contrast } }, mergeKey)}
          />
          <Slider
            label="Saturación"
            title="Hace los colores más vivos o más apagados"
            value={clip.color.saturation}
            defaultValue={0}
            min={-1}
            max={1}
            step={0.02}
            format={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`}
            clipId={clip.id}
            prop="color.saturation"
            onChange={(saturation, mergeKey) => update({ color: { saturation } }, mergeKey)}
          />
          <Slider
            label="Temperatura"
            title="Desplaza los tonos hacia cálido o frío"
            value={clip.color.temperature}
            defaultValue={0}
            min={-1}
            max={1}
            step={0.02}
            format={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`}
            clipId={clip.id}
            prop="color.temperature"
            onChange={(temperature, mergeKey) => update({ color: { temperature } }, mergeKey)}
          />
        </Section>
      )}

      {isMediaVisual && (
        <Section title="Pantalla verde" defaultOpen={false}>
          <Toggle
            label="Activar pantalla verde"
            title="Elimina un color sólido de fondo para dejarlo transparente"
            checked={clip.chroma !== null}
            onChange={(checked) =>
              update({
                chroma: checked
                  ? { color: '#00b140', tolerance: 0.35, softness: 0.1 }
                  : null
              })
            }
          />

          {clip.chroma && (
            <>
              <div className="insp-row-split" title="Color del fondo que se quiere quitar">
                <label htmlFor="chroma-color">Color</label>
                <ColorPicker
                  id="chroma-color"
                  ariaLabel="Color de pantalla verde"
                  value={clip.chroma.color}
                  onChange={(color, mergeKey) =>
                    update({ chroma: { ...clip.chroma!, color } }, mergeKey)
                  }
                />
              </div>
              <Slider
                label="Tolerancia"
                title="Cuánto margen de tonos parecidos se elimina"
                value={clip.chroma.tolerance}
                defaultValue={0.35}
                min={0}
                max={1}
                step={0.01}
                format={(v) => `${Math.round(v * 100)}%`}
                clipId={clip.id}
                prop="chroma.tolerance"
                onChange={(tolerance, mergeKey) =>
                  update({ chroma: { ...clip.chroma!, tolerance } }, mergeKey)
                }
              />
              <Slider
                label="Suavizado"
                title="Suaviza los bordes del recorte para que se vea natural"
                value={clip.chroma.softness}
                defaultValue={0.1}
                min={0}
                max={1}
                step={0.01}
                format={(v) => `${Math.round(v * 100)}%`}
                clipId={clip.id}
                prop="chroma.softness"
                onChange={(softness, mergeKey) =>
                  update({ chroma: { ...clip.chroma!, softness } }, mergeKey)
                }
              />
            </>
          )}
        </Section>
      )}

      {hasAudio && (
        <Section title="Audio" defaultOpen={clip.kind === 'audio'}>
          <Slider
            label="Volumen"
            title="Ajusta el volumen del sonido de 0% a 200%"
            value={Math.min(2, clip.volume)}
            defaultValue={1}
            min={0}
            max={2}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            clipId={clip.id}
            prop="volume"
            onChange={(volume, mergeKey) => update({ volume }, mergeKey)}
          />

          <div className="insp-row-split" title="Silencia por completo este clip">
            <label>Sonido</label>
            <button
              type="button"
              className={`btn ${clip.muted ? 'active' : ''}`}
              title={clip.muted ? 'Activar sonido del clip' : 'Silenciar este clip'}
              onClick={() => update({ muted: !clip.muted })}
            >
              {clip.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              <span>{clip.muted ? 'Silenciado' : 'Silenciar'}</span>
            </button>
          </div>

          <Slider
            label="Entrada"
            title="Sube el volumen poco a poco al empezar el clip"
            value={clip.fadeIn}
            defaultValue={0}
            min={0}
            max={Math.max(0.1, Math.min(5, clip.duration))}
            step={0.1}
            format={(v) => `${v.toFixed(1)} s`}
            clipId={clip.id}
            prop="fadeIn"
            onChange={(fadeIn, mergeKey) => update({ fadeIn }, mergeKey)}
          />
          <Slider
            label="Salida"
            title="Baja el volumen poco a poco al terminar el clip"
            value={clip.fadeOut}
            defaultValue={0}
            min={0}
            max={Math.max(0.1, Math.min(5, clip.duration))}
            step={0.1}
            format={(v) => `${v.toFixed(1)} s`}
            clipId={clip.id}
            prop="fadeOut"
            onChange={(fadeOut, mergeKey) => update({ fadeOut }, mergeKey)}
          />
        </Section>
      )}

      {hasSpeed && (
        <Section title="Velocidad" defaultOpen={false}>
          <Slider
            label="Velocidad"
            title="Acelera o pone en cámara lenta el clip"
            value={Math.min(4, Math.max(0.25, clip.speed))}
            defaultValue={1}
            min={0.25}
            max={4}
            step={0.05}
            format={(v) => `${v.toFixed(2).replace(/\.?0+$/, '')}x`}
            clipId={clip.id}
            prop="speed"
            onChange={(speed, mergeKey) => setSpeed(speed, mergeKey)}
          />
          <div className="insp-presets" role="group" aria-label="Velocidades rápidas">
            {SPEED_PRESETS.map((speed) => (
              <button
                key={speed}
                type="button"
                className={`btn ${Math.abs(clip.speed - speed) < 0.01 ? 'active' : ''}`}
                title={`Poner la velocidad a ${speed}x`}
                onClick={() => setSpeed(speed)}
              >
                {speed}x
              </button>
            ))}
          </div>
        </Section>
      )}

      {selectedClips.length === 1 && isVisual && (
        <Section title="Movimiento" defaultOpen>
          <MotionSection clip={clip} />
        </Section>
      )}

      {isVisual && (
        <Section title="Animación" defaultOpen={false}>
          <div className="insp-anim-list">
            <button
              type="button"
              className="btn"
              title="Acerca la imagen suavemente durante todo el clip"
              onClick={() => applyAnimation('zoom-in')}
            >
              <Sparkles size={13} /> Acercar lentamente
            </button>
            <button
              type="button"
              className="btn"
              title="Aleja la imagen suavemente durante todo el clip"
              onClick={() => applyAnimation('zoom-out')}
            >
              <Sparkles size={13} /> Alejar lentamente
            </button>
            <button
              type="button"
              className="btn"
              title="Desliza el clip desde el borde izquierdo hasta el centro"
              onClick={() => applyAnimation('slide-left')}
            >
              <Sparkles size={13} /> Entrar desde la izquierda
            </button>
            <button
              type="button"
              className="btn"
              title="Hace aparecer el clip de forma gradual al inicio"
              onClick={() => applyAnimation('fade-in')}
            >
              <Sparkles size={13} /> Aparecer
            </button>
            <button
              type="button"
              className="btn ghost danger"
              disabled={!hasAnimation}
              title="Elimina todas las animaciones de movimiento y opacidad"
              onClick={() => applyAnimation('clear')}
            >
              <RotateCcw size={13} /> Quitar animación
            </button>
          </div>
        </Section>
      )}
    </div>
  )
}
