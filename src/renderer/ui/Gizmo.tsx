/** Selección directa sobre la vista previa: clic para elegir, arrastrar para mover, esquinas para escalar. */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { findClip } from '../../core/model.ts'
import { hasMotion, poseAt } from '../../core/motion.ts'
import { actions, currentTime, editor, engine, previewBoxes, previewCanvas, run, useProject, useUi, usePlayer } from '../app.ts'
import type { Box } from '../engine/compositor.ts'
import { MotionPath } from './MotionPath.tsx'
import './gizmo.css'

interface Drag {
  clipId: string
  mode: 'move' | 'scale'
  pointerX: number
  pointerY: number
  x: number
  y: number
  scale: number
  distance: number
  /** Instante del clip que se está colocando. */
  time: number
  key: string
}

export function Gizmo() {
  const project = useProject()
  const selection = useUi((s) => s.selection)
  const { playing } = usePlayer()
  const layer = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [, setFrame] = useState(0)
  const [guides, setGuides] = useState({ x: false, y: false })

  useEffect(() => {
    let off = () => {}
    void engine().then((player) => {
      off = player.onFrame(() => setFrame((n) => n + 1))
    })
    return () => off()
  }, [])

  // La capa se coloca exactamente encima del lienzo.
  const canvas = previewCanvas.getBoundingClientRect()
  const parent = layer.current?.parentElement?.getBoundingClientRect()
  const k = canvas.width / project.settings.width
  const frame = parent
    ? { left: canvas.left - parent.left, top: canvas.top - parent.top, width: canvas.width, height: canvas.height }
    : { left: 0, top: 0, width: 0, height: 0 }

  const boxes = previewBoxes()
  const selected = boxes.find((b) => b.clipId === selection[0])
  const selectedEntry = selection.length === 1 ? findClip(project, selection[0]!) : null
  const motionEntry =
    selectedEntry &&
    selectedEntry.clip.kind !== 'audio' &&
    !selectedEntry.track.hidden &&
    hasMotion(selectedEntry.clip)
      ? selectedEntry
      : null

  const toProject = (e: { clientX: number; clientY: number }) => {
    const rect = previewCanvas.getBoundingClientRect()
    const scale = project.settings.width / rect.width
    return { x: (e.clientX - rect.left) * scale, y: (e.clientY - rect.top) * scale }
  }

  const contains = (box: Box, p: { x: number; y: number }) => {
    const cos = Math.cos(-box.rotation)
    const sin = Math.sin(-box.rotation)
    const dx = p.x - box.x
    const dy = p.y - box.y
    return Math.abs(dx * cos - dy * sin) <= box.width / 2 && Math.abs(dx * sin + dy * cos) <= box.height / 2
  }

  const begin = (e: ReactPointerEvent, clipId: string, mode: Drag['mode']) => {
    const found = findClip(editor.project, clipId)
    const box = previewBoxes().find((b) => b.clipId === clipId)
    if (!found || !box || found.track.locked) return
    const p = toProject(e)
    const time = Math.max(0, Math.min(found.clip.duration, currentTime() - found.clip.start))
    const now = poseAt(found.clip, time)
    drag.current = {
      clipId,
      mode,
      pointerX: p.x,
      pointerY: p.y,
      x: now.x,
      y: now.y,
      scale: now.scale,
      time,
      distance: Math.max(1, Math.hypot(p.x - box.x, p.y - box.y)),
      key: `gizmo:${clipId}:${Date.now()}`
    }
    layer.current!.setPointerCapture(e.pointerId)
  }

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return
    const p = toProject(e)
    const hit = [...previewBoxes()].reverse().find((b) => contains(b, p))
    if (!hit) return actions.select([])
    actions.select([hit.clipId])
    begin(e, hit.clipId, 'move')
  }

  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = toProject(e)
    const { width, height } = project.settings
    if (d.mode === 'move') {
      if (Math.hypot(p.x - d.pointerX, p.y - d.pointerY) * k < 3) return
      let x = d.x + (p.x - d.pointerX) / width
      let y = d.y + (p.y - d.pointerY) / height
      // Imán al centro.
      const snapX = Math.abs(x * width * k) < 7
      const snapY = Math.abs(y * height * k) < 7
      if (snapX) x = 0
      if (snapY) y = 0
      setGuides({ x: snapX, y: snapY })
      const clamp = (v: number) => Math.max(-3, Math.min(3, v))
      run('clip.pose', { clipId: d.clipId, time: d.time, x: clamp(x), y: clamp(y) }, { mergeKey: d.key, label: 'Mover en pantalla' })
    } else {
      const box = previewBoxes().find((b) => b.clipId === d.clipId)
      if (!box) return
      const start = findClip(editor.project, d.clipId)
      if (!start) return
      const scale = Math.max(0.05, Math.min(20, d.scale * (Math.hypot(p.x - box.x, p.y - box.y) / d.distance)))
      run('clip.pose', { clipId: d.clipId, time: d.time, scale }, { mergeKey: d.key, label: 'Cambiar tamaño' })
    }
  }

  const stop = () => {
    drag.current = null
    setGuides({ x: false, y: false })
  }

  return (
    <div
      ref={layer}
      className="gizmo"
      style={frame}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      {guides.x && <span className="gizmo-guide vertical" />}
      {guides.y && <span className="gizmo-guide horizontal" />}
      {selected && !playing && (
        <div
          className="gizmo-box"
          style={{
            left: (selected.x - selected.width / 2) * k,
            top: (selected.y - selected.height / 2) * k,
            width: selected.width * k,
            height: selected.height * k,
            rotate: `${selected.rotation}rad`
          }}
        >
          {['nw', 'ne', 'sw', 'se'].map((corner) => (
            <span
              key={corner}
              className={`gizmo-handle hexagon ${corner}`}
              title="Arrastra para cambiar el tamaño"
              onPointerDown={(e) => {
                e.stopPropagation()
                begin(e, selected.clipId, 'scale')
              }}
            />
          ))}
        </div>
      )}
      {motionEntry && !playing && (
        <MotionPath
          clip={motionEntry.clip}
          locked={motionEntry.track.locked}
          width={frame.width}
          height={frame.height}
          onGuides={setGuides}
        />
      )}
    </div>
  )
}
