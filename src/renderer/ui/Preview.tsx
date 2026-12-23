import { Crop, Maximize, Minimize, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { findClip, projectDuration } from '../../core/model.ts'
import { engine, previewCanvas, seek, setUi, togglePlay, useProject, usePlayer, useUi } from '../app.ts'
import { Tip } from './Tip.tsx'
import { Gizmo } from './Gizmo.tsx'

export const timecode = (s: number, fps = 30) => {
  const frames = Math.round(s * fps)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(Math.floor(frames / fps / 60))}:${two(Math.floor(frames / fps) % 60)}.${two(frames % fps)}`
}

/** La vista previa a pantalla completa, con sus propios controles. */
export function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.querySelector('.preview')?.requestFullscreen()
}

function useFullscreen() {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const update = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  return full
}

/** A pantalla completa los controles se apartan mientras se reproduce y el ratón está quieto. */
function useIdle(active: boolean) {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    setIdle(false)
    if (!active) return
    let timer = window.setTimeout(() => setIdle(true), 2500)
    const wake = () => {
      setIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setIdle(true), 2500)
    }
    window.addEventListener('mousemove', wake)
    window.addEventListener('keydown', wake)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('mousemove', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [active])
  return idle
}

const VIEW_ZOOMS = [1, 0.75, 0.5, 0.35]

export function Preview() {
  const full = useFullscreen()
  const project = useProject()
  const { time, playing } = usePlayer()
  const selected = useUi((s) => s.selection[0])
  const kind = selected ? findClip(project, selected)?.clip.kind : undefined
  const stage = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const { width, height, fps } = project.settings
  // Alejar la vista deja margen alrededor del video, para colocar cosas fuera del encuadre.
  const [viewZoom, setViewZoom] = useState(1)
  const scale = full ? 1 : viewZoom

  useEffect(() => {
    const element = stage.current!
    element.appendChild(previewCanvas)
    const observer = new ResizeObserver(([entry]) => setSize(entry!.contentRect))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!size.width) return
    const shown = Math.min(size.width, (size.height * width) / height) * scale
    previewCanvas.style.width = `${shown}px`
    previewCanvas.style.height = `${(shown * height) / width}px`
    void engine().then((player) => player.setPreviewWidth(shown * window.devicePixelRatio))
  }, [size, width, height, scale])

  useEffect(() => {
    const element = stage.current!
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setViewZoom((v) => Math.max(VIEW_ZOOMS.at(-1)!, Math.min(1, v * Math.exp(-e.deltaY * 0.002))))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  const duration = projectDuration(project)
  const idle = useIdle(full && playing)
  return (
    <section className={`preview ${full ? 'full' : ''} ${idle ? 'idle' : ''}`}>
      <div className="stage" ref={stage} onClick={full ? togglePlay : undefined}>
        {!full && <Gizmo />}
        {duration === 0 && <p className="stage-hint rise">Arrastra aquí tus videos, imágenes o música para empezar</p>}
      </div>
      <div className="transport">
        {full && (
          <input
            type="range"
            className="fs-seek"
            aria-label="Posición del video"
            min={0}
            max={duration || 1}
            step={0.01}
            value={Math.min(time, duration)}
            onChange={(e) => seek(Number(e.target.value))}
            // Sin foco, las flechas y el espacio siguen siendo los del editor.
            onPointerUp={(e) => e.currentTarget.blur()}
          />
        )}
        <span className="time">{timecode(time, fps)}</span>
        <Tip title="Ir al inicio" keys="Inicio"><button className="btn ghost icon" onClick={() => seek(0)} aria-label="Ir al inicio"><SkipBack size={16} /></button></Tip>
        <Tip title={playing ? 'Pausar' : 'Reproducir'} keys="Espacio">
          <button className="play hexagon" onClick={togglePlay} aria-label={playing ? 'Pausar' : 'Reproducir'}>
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
        </Tip>
        <Tip title="Ir al final" keys="Fin"><button className="btn ghost icon" onClick={() => seek(duration)} aria-label="Ir al final"><SkipForward size={16} /></button></Tip>
        <span className="time dim">{timecode(duration, fps)}</span>
        <Tip title="Recortar imagen" text="Elige qué parte del video o la foto se ve">
          <button
            className="btn ghost icon"
            disabled={kind !== 'video' && kind !== 'image'}
            onClick={() => setUi({ cropClipId: selected })}
            aria-label="Recortar imagen"
          >
            <Crop size={16} />
          </button>
        </Tip>
        {!full && (
          <Tip title="Alejar la vista" text="Deja margen alrededor del video para colocar cosas fuera del encuadre. También con Ctrl y la rueda.">
            <button
              className="btn ghost view-zoom"
              onClick={() => setViewZoom((v) => VIEW_ZOOMS.find((z) => z < v - 0.01) ?? 1)}
              aria-label={`Tamaño de la vista: ${Math.round(viewZoom * 100)} %`}
            >
              {Math.round(viewZoom * 100)} %
            </button>
          </Tip>
        )}
        <Tip title={full ? 'Salir de pantalla completa' : 'Pantalla completa'} keys={full ? 'Esc' : 'F'}>
          <button className="btn ghost icon" onClick={toggleFullscreen} aria-label={full ? 'Salir de pantalla completa' : 'Pantalla completa'}>
            {full ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        </Tip>
      </div>
    </section>
  )
}
