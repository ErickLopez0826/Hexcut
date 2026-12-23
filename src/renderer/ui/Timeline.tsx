import {
  AudioLines,
  AudioWaveform,
  Bookmark,
  Copy,
  Delete,
  Eye,
  EyeOff,
  Film,
  Gauge,
  Image as ImageIcon,
  Lock,
  LockOpen,
  Magnet,
  Maximize2,
  Minus,
  Music,
  Plus,
  Scissors,
  ShieldCheck,
  SquareSplitHorizontal,
  Trash,
  Type,
  Volume2,
  VolumeX,
  EllipsisVertical,
  Rows3
} from 'lucide-react'
import { effectName } from '../../core/catalog/effects.ts'
import { filterRecipe } from '../../core/catalog/filters.ts'
import { transitionName } from '../../core/catalog/transitions.ts'
import { clipMenu, trackMenu } from './clipMenu.tsx'
import { AiBadge, ShieldMark } from './AiMark.tsx'
import { useBoxSelect } from './useBoxSelect.ts'
import { openMenu } from './Menu.tsx'
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject
} from 'react'
import {
  EPS,
  clipEnd,
  findClip,
  projectDuration,
  type Asset,
  type Clip,
  type Marker,
  type Project,
  type Track
} from '../../core/model.ts'
import { findSound } from '../../core/catalog/sounds.ts'
import { actions, currentTime, editor, run, seek, setUi, usePlayer, useProject, useUi } from '../app.ts'
import { MasterVolume } from './MasterVolume.tsx'
import { Tip } from './Tip.tsx'
import { ToolDemo } from './ToolDemo.tsx'
import { Waveform } from './Waveform.tsx'
import './timeline.css'

// Píxeles por segundo: con el mínimo caben unos 30 minutos a la vista.
const MIN_ZOOM = 0.5
const MAX_ZOOM = 300
const DEFAULT_ZOOM = 60
const HEADER_WIDTH = 196
const GUTTER_LEFT = 10
const SNAP_PX = 8
const DRAG_THRESHOLD_PX = 3
const ASSET_MIME = 'application/x-hexcut-asset'
const SOUND_MIME = 'application/x-hexcut-sound'
const TRANSITION_MIME = 'application/x-hexcut-transition'
/** A esta distancia de una unión todavía vale soltar la transición fuera de un clip. */
const CUT_REACH = 60

/** Clip en cuyo inicio caería una transición soltada en `time`: la unión más cercana. */
function cutAt(track: Track, time: number, zoom: number): Clip | null {
  if (track.kind !== 'visual' || track.locked) return null
  let best: Clip | null = null
  let distance = Infinity
  for (const clip of track.clips) {
    const d = Math.abs(clip.start - time) * zoom
    if (d < distance) [best, distance] = [clip, d]
  }
  const over = track.clips.some((c) => time >= c.start && time < c.start + c.duration)
  return over || distance <= CUT_REACH ? best : null
}

const RULER_STEPS = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600] as const

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const snapFrame = (seconds: number, fps: number) => Math.round(seconds * fps) / fps

const zoomToSlider = (zoom: number) =>
  Math.log(clamp(zoom, MIN_ZOOM, MAX_ZOOM) / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM)

const sliderToZoom = (value: number) =>
  MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, clamp(value, 0, 1))

const trackKindForClip = (kind: Clip['kind']): Track['kind'] =>
  kind === 'audio' ? 'audio' : 'visual'

function overlapsTrack(track: Track, start: number, duration: number, ignoreClipId?: string): boolean {
  return track.clips.some(
    (c) => c.id !== ignoreClipId && start < clipEnd(c) - EPS && start + duration > c.start + EPS
  )
}

function formatRulerTime(seconds: number, showTenths: boolean): string {
  const safe = Math.max(0, seconds)
  const mins = Math.floor(safe / 60)
  const secs = safe - mins * 60
  if (showTenths) {
    const whole = Math.floor(secs)
    const tenth = Math.round((secs - whole) * 10)
    if (tenth === 10) return formatRulerTime(Math.round(safe), false)
    return `${mins}:${String(whole).padStart(2, '0')}.${tenth}`
  }
  return `${mins}:${String(Math.round(secs)).padStart(2, '0')}`
}

function formatShortTime(seconds: number): string {
  const safe = Math.max(0, seconds)
  const mins = Math.floor(safe / 60)
  const secs = safe - mins * 60
  return `${mins}:${secs.toFixed(2).padStart(5, '0')}`
}

function formatSpeed(speed: number): string {
  const rounded = Math.round(speed * 100) / 100
  return `${rounded}x`
}

function collectSnapPoints(project: Project, ...excluded: string[]): number[] {
  const points: number[] = [0, currentTime()]
  for (const marker of project.markers) points.push(marker.time)
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (excluded.includes(clip.id)) continue
      points.push(clip.start, clipEnd(clip))
    }
  }
  return points
}

function snapMovePosition(
  rawStart: number,
  duration: number,
  points: number[],
  zoom: number
): { start: number; guide: number | null } {
  const threshold = SNAP_PX / zoom
  let bestStart = Math.max(0, rawStart)
  let bestDist = threshold
  let guide: number | null = null

  for (const point of points) {
    const dStart = Math.abs(rawStart - point)
    if (dStart <= bestDist) {
      bestDist = dStart
      bestStart = Math.max(0, point)
      guide = point
    }
    const candidateFromEnd = point - duration
    if (candidateFromEnd >= -EPS) {
      const dEnd = Math.abs(rawStart + duration - point)
      if (dEnd < bestDist) {
        bestDist = dEnd
        bestStart = Math.max(0, candidateFromEnd)
        guide = point
      }
    }
  }

  return { start: bestStart, guide }
}

function snapEdgePosition(
  rawTime: number,
  points: number[],
  zoom: number,
  minTime: number,
  maxTime: number
): { time: number; guide: number | null } {
  const threshold = SNAP_PX / zoom
  let bestTime = rawTime
  let bestDist = threshold
  let guide: number | null = null

  for (const point of points) {
    if (point < minTime - EPS || point > maxTime + EPS) continue
    const dist = Math.abs(rawTime - point)
    if (dist <= bestDist) {
      bestDist = dist
      bestTime = point
      guide = point
    }
  }

  return { time: bestTime, guide }
}

function ClipKindIcon({ kind }: { kind: Clip['kind'] }) {
  switch (kind) {
    case 'video':
      return <Film size={12} className="tl-clip-kind-icon" />
    case 'audio':
      return <Music size={12} className="tl-clip-kind-icon" />
    case 'text':
      return <Type size={12} className="tl-clip-kind-icon" />
    case 'image':
      return <ImageIcon size={12} className="tl-clip-kind-icon" />
  }
}

interface DragGhost {
  clipId: string
  clip: Clip
  start: number
  targetTrackId: string // track id or 'new'
  newTrackPosition: 'top' | 'bottom' | null
  invalid: boolean
}

interface TrimPreview {
  clipId: string
  start: number
  end: number
}

interface AssetDropPreview {
  time: number
  trackId: string | null
  valid: boolean
}

type ClipMotion = 'split-left' | 'split-right' | 'enter'

interface ExitClip {
  id: string
  trackId: string
  kind: Clip['kind']
  start: number
  duration: number
}

const CLIP_KIND_COLOR: Record<Clip['kind'], string> = {
  video: 'var(--video)',
  audio: 'var(--audio)',
  text: 'var(--title)',
  image: 'var(--image)'
}

interface DragSession {
  pointerId: number
  clip: Clip
  sourceTrack: Track
  startX: number
  startY: number
  grabOffsetSec: number
  active: boolean
  ghost: DragGhost | null
  /** Todo lo que se arrastra: el clip agarrado primero y, si estaba seleccionado, sus compañeros. */
  group: { clip: Clip; track: Track }[]
  move: { delta: number; trackOffset: number } | null
}

interface TrimSession {
  pointerId: number
  clip: Clip
  track: Track
  edge: 'start' | 'end'
  grabOffsetSec: number
  minBound: number
  maxBound: number
  preview: TrimPreview
}

/**
 * Isolated playhead component: the ONLY timeline subscriber to usePlayer()
 * so playback updates do not re-render clips or tracks on every frame.
 */
const Playhead = memo(function Playhead({
  zoom,
  scrollRef,
  rowCount
}: {
  zoom: number
  scrollRef: RefObject<HTMLDivElement | null>
  rowCount: number
}) {
  const { time, playing } = usePlayer()
  const leftPx = time * zoom

  useEffect(() => {
    if (!playing) return
    const el = scrollRef.current
    if (!el) return
    const viewWidth = el.clientWidth - HEADER_WIDTH - GUTTER_LEFT
    if (viewWidth <= 0) return
    const margin = Math.min(64, viewWidth * 0.15)
    if (leftPx > el.scrollLeft + viewWidth - margin) {
      el.scrollLeft = Math.max(0, leftPx - viewWidth * 0.2)
    } else if (leftPx < el.scrollLeft) {
      el.scrollLeft = Math.max(0, leftPx - margin)
    }
  }, [playing, leftPx, scrollRef])

  return (
    <>
      <div className="tl-playhead-head-layer" aria-hidden="true">
        <div className="tl-playhead-coord">
          <div className="tl-playhead-head hexagon" style={{ left: `${leftPx}px` }} />
        </div>
      </div>
      <div
        className="tl-playhead-line-layer"
        style={{ gridRow: `1 / ${rowCount + 4}` }}
        aria-hidden="true"
      >
        <div className="tl-playhead-coord">
          <div className="tl-playhead-line" style={{ left: `${leftPx}px` }} />
        </div>
      </div>
    </>
  )
})

const TrackHeader = memo(function TrackHeader({
  track,
  gridRow
}: {
  track: Track
  gridRow: number
}) {
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(track.name)

  const commitName = () => {
    const trimmed = draftName.trim()
    setEditing(false)
    if (trimmed && trimmed !== track.name) {
      run('track.update', { trackId: track.id, name: trimmed })
    }
  }

  const menu = () =>
    trackMenu(track, () => {
      setDraftName(track.name)
      setEditing(true)
    })

  return (
    <div
      className={`tl-track-header ${track.kind} ${track.locked ? 'locked' : ''}`}
      style={{ gridRow }}
      onContextMenu={(e) => openMenu(e, menu())}
    >
      <span className="tl-track-stripe" aria-hidden="true" />
      {editing ? (
        <input
          className="tl-track-name-input"
          value={draftName}
          autoFocus
          onChange={(e) => setDraftName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitName()
            if (e.key === 'Escape') {
              setDraftName(track.name)
              setEditing(false)
            }
          }}
        />
      ) : (
        <span
          className="tl-track-name"
          title={`${track.name} (doble clic para renombrar)`}
          onDoubleClick={() => {
            setDraftName(track.name)
            setEditing(true)
          }}
        >
          {track.name}
        </span>
      )}
      <AiBadge aspects={track.ai} />
      <div className="tl-track-controls">
        {track.aiLock && (
          <button
            type="button"
            className="tl-track-btn on warn"
            aria-label="Quitar la protección de la IA"
            aria-pressed
            title="Pista protegida de la IA. Pulsa para permitir que la cambie"
            onClick={() => actions.setAiProtection({ trackId: track.id }, false)}
          >
            <ShieldCheck size={13} />
          </button>
        )}
        <button
          type="button"
          className={`tl-track-btn ${track.muted ? 'on danger' : ''}`}
          aria-label={track.muted ? 'Activar sonido de la pista' : 'Silenciar pista'}
          aria-pressed={track.muted}
          title={track.muted ? 'Activar sonido' : 'Silenciar'}
          onClick={() => run('track.update', { trackId: track.id, muted: !track.muted })}
        >
          {track.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
        {track.kind === 'visual' && (
          <button
            type="button"
            className={`tl-track-btn ${track.hidden ? 'on' : ''}`}
            aria-label={track.hidden ? 'Mostrar pista' : 'Ocultar pista'}
            aria-pressed={track.hidden}
            title={track.hidden ? 'Mostrar' : 'Ocultar'}
            onClick={() => run('track.update', { trackId: track.id, hidden: !track.hidden })}
          >
            {track.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        )}
        <button
          type="button"
          className={`tl-track-btn ${track.locked ? 'on warn' : ''}`}
          aria-label={track.locked ? 'Desbloquear pista' : 'Bloquear pista'}
          aria-pressed={track.locked}
          title={track.locked ? 'Desbloquear' : 'Bloquear'}
          onClick={() => run('track.update', { trackId: track.id, locked: !track.locked })}
        >
          {track.locked ? <Lock size={13} /> : <LockOpen size={13} />}
        </button>
        <button
          type="button"
          className="tl-track-btn"
          aria-label="Más opciones de la pista"
          title="Más opciones: subir, bajar o quitar la pista"
          onClick={(e) => openMenu(e, menu())}
        >
          <EllipsisVertical size={13} />
        </button>
      </div>
    </div>
  )
})

const ClipItem = memo(function ClipItem({
  clip,
  track,
  asset,
  zoom,
  selected,
  highlighted,
  motion,
  isDragging,
  trimPreview,
  onClipPointerDown,
  onClipPointerMove,
  onClipPointerUp,
  onClipPointerCancel,
  onTrimPointerDown,
  onTrimPointerMove,
  onTrimPointerUp,
  onTrimPointerCancel
}: {
  clip: Clip
  track: Track
  asset: Asset | undefined
  zoom: number
  selected: boolean
  highlighted: boolean
  motion: ClipMotion | undefined
  isDragging: boolean
  trimPreview: TrimPreview | null
  onClipPointerDown: (e: PointerEvent<HTMLDivElement>, clip: Clip, track: Track) => void
  onClipPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  onClipPointerUp: (e: PointerEvent<HTMLDivElement>) => void
  onClipPointerCancel: (e: PointerEvent<HTMLDivElement>) => void
  onTrimPointerDown: (
    e: PointerEvent<HTMLDivElement>,
    clip: Clip,
    track: Track,
    edge: 'start' | 'end'
  ) => void
  onTrimPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  onTrimPointerUp: (e: PointerEvent<HTMLDivElement>) => void
  onTrimPointerCancel: (e: PointerEvent<HTMLDivElement>) => void
}) {
  const start = trimPreview ? trimPreview.start : clip.start
  const duration = trimPreview ? trimPreview.end - trimPreview.start : clip.duration
  const leftPx = start * zoom
  const widthPx = Math.max(4, duration * zoom)
  const isTrimming = trimPreview !== null
  const effectiveSourceIn = trimPreview
    ? Math.max(0, clip.sourceIn + (trimPreview.start - clip.start) * clip.speed)
    : clip.sourceIn
  const waveformPath =
    asset && (clip.kind === 'audio' || (clip.kind === 'video' && asset.hasAudio))
      ? (asset.proxyPath ?? asset.path)
      : null

  const transitionWidth = clip.transition
    ? Math.min(duration, clip.transition.duration) * zoom
    : 0
  const fadeInWidth = clip.fadeIn > EPS ? Math.min(duration, clip.fadeIn) * zoom : 0
  const fadeOutWidth = clip.fadeOut > EPS ? Math.min(duration, clip.fadeOut) * zoom : 0
  const hasSpeed = Math.abs(clip.speed - 1) > 0.001
  const hasFilter = clip.filter !== 'none'
  const chip = (label: string, title: string, remove: Record<string, unknown>) => (
    <span className="tl-chip" title={title} key={title}>
      <span className="tl-chip-name">{label}</span>
      {!track.locked && (
        <button
          type="button"
          aria-label={`Quitar ${title}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            run('clip.update', { clipIds: [clip.id], ...remove })
          }}
        >
          ×
        </button>
      )}
    </span>
  )

  const classes = [
    'tl-clip',
    `kind-${clip.kind}`,
    selected ? 'selected' : '',
    highlighted ? 'highlighted' : '',
    motion === 'split-left' ? 'tl-split-left' : '',
    motion === 'split-right' ? 'tl-split-right' : '',
    motion === 'enter' ? 'tl-clip-enter' : '',
    isDragging ? 'dragging' : '',
    isTrimming ? 'trimming' : '',
    track.locked ? 'locked' : '',
    track.hidden ? 'track-hidden' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={classes}
      data-clip-id={clip.id}
      style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
      onPointerDown={(e) => onClipPointerDown(e, clip, track)}
      onPointerMove={onClipPointerMove}
      onPointerUp={onClipPointerUp}
      onPointerCancel={onClipPointerCancel}
      onContextMenu={(e) => openMenu(e, clipMenu(clip.id))}
    >
      <div className="tl-clip-inner">
        {waveformPath !== null && (
          <Waveform
            path={waveformPath}
            sourceIn={effectiveSourceIn}
            speed={clip.speed}
            duration={duration}
            widthPx={widthPx}
            variant={clip.kind === 'audio' ? 'full' : 'bottom'}
            muted={clip.muted || track.muted}
          />
        )}

        {transitionWidth > 1 && (
          <div
            className="tl-clip-transition"
            style={{ width: `${transitionWidth}px` }}
            aria-hidden="true"
          />
        )}

        {fadeInWidth > 1 && (
          <svg
            className="tl-clip-fade tl-clip-fade-in"
            style={{ width: `${fadeInWidth}px` }}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polygon points="0,0 100,0 0,100" />
            <line x1="0" y1="100" x2="100" y2="0" />
          </svg>
        )}

        {fadeOutWidth > 1 && (
          <svg
            className="tl-clip-fade tl-clip-fade-out"
            style={{ width: `${fadeOutWidth}px` }}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polygon points="0,0 100,0 100,100" />
            <line x1="0" y1="0" x2="100" y2="100" />
          </svg>
        )}

        <div className="tl-clip-content">
          <ClipKindIcon kind={clip.kind} />
          <AiBadge aspects={clip.ai} />
          {clip.aiLock && <ShieldMark />}
          <span className="tl-clip-name">{clip.name}</span>
          <span className="tl-clip-badges">
            {clip.transition &&
              chip(`⇄ ${transitionName(clip.transition.type)}`, `Transición: ${transitionName(clip.transition.type)}`, { transition: null })}
            {hasFilter &&
              chip(`◐ ${filterRecipe(clip.filter).name}`, `Filtro: ${filterRecipe(clip.filter).name}`, { filter: 'none' })}
            {clip.effects.map((effect) =>
              chip(`✦ ${effectName(effect.type)}`, `Efecto: ${effectName(effect.type)}`, {
                effects: clip.effects.filter((e) => e.type !== effect.type)
              })
            )}
            {hasSpeed && (
              <span className="tl-badge tl-badge-speed" title={`Velocidad: ${formatSpeed(clip.speed)}`}>
                <Gauge size={11} />
                <span>{formatSpeed(clip.speed)}</span>
              </span>
            )}
            {clip.muted && (
              <span className="tl-badge tl-badge-muted" title="Clip silenciado">
                <VolumeX size={11} />
              </span>
            )}
          </span>
        </div>

        {!track.locked && (
          <>
            <div
              className="tl-trim-handle tl-trim-left"
              onPointerDown={(e) => onTrimPointerDown(e, clip, track, 'start')}
              onPointerMove={onTrimPointerMove}
              onPointerUp={onTrimPointerUp}
              onPointerCancel={onTrimPointerCancel}
            />
            <div
              className="tl-trim-handle tl-trim-right"
              onPointerDown={(e) => onTrimPointerDown(e, clip, track, 'end')}
              onPointerMove={onTrimPointerMove}
              onPointerUp={onTrimPointerUp}
              onPointerCancel={onTrimPointerCancel}
            />
          </>
        )}
      </div>
    </div>
  )
})

export function Timeline() {
  const project = useProject()
  const selection = useUi((s) => s.selection)
  const zoom = useUi((s) => s.zoom)
  const [compact, setCompact] = useState(() => localStorage.getItem('hexcut:compact-tracks') === '1')
  const toggleCompact = () => {
    localStorage.setItem('hexcut:compact-tracks', compact ? '0' : '1')
    setCompact(!compact)
  }
  const snapping = useUi((s) => s.snapping)
  const highlighted = useUi((s) => s.highlighted)
  const busy = useUi((s) => s.busy)

  const scrollRef = useRef<HTMLDivElement>(null)
  const originRef = useRef<HTMLDivElement>(null)
  const trackRowRefs = useRef(new Map<string, HTMLDivElement>())
  const pendingScrollLeftRef = useRef<number | null>(null)
  const dragSessionRef = useRef<DragSession | null>(null)
  const trimSessionRef = useRef<TrimSession | null>(null)
  const scrubbingRef = useRef<{ pointerId: number; deselectOnClick: boolean; moved: boolean; startX: number } | null>(null)

  const [viewportWidth, setViewportWidth] = useState(800)
  const [visibleWindow, setVisibleWindow] = useState({ startPx: 0, endPx: 1400 })
  const [dragGhosts, setDragGhosts] = useState<DragGhost[]>([])
  const gridRef = useRef<HTMLDivElement>(null)
  const [trimPreview, setTrimPreview] = useState<TrimPreview | null>(null)
  const [snapGuide, setSnapGuide] = useState<number | null>(null)
  const [assetDrop, setAssetDrop] = useState<AssetDropPreview | null>(null)
  /** Mientras se arrastra una transición: se marcan las uniones y en cuál caería. */
  const [transitionDrop, setTransitionDrop] = useState<{ clipId: string | null } | null>(null)
  useEffect(() => {
    const end = () => setTransitionDrop(null)
    window.addEventListener('dragend', end)
    return () => window.removeEventListener('dragend', end)
  }, [])
  const [zooming, setZooming] = useState(false)
  const [clipMotions, setClipMotions] = useState<Map<string, { motion: ClipMotion; token: number }>>(
    () => new Map()
  )
  const [exitClips, setExitClips] = useState<ExitClip[]>([])
  const zoomTimerRef = useRef<number>(0)
  const prevProjectRef = useRef<Project>(editor.project)
  const motionTimersRef = useRef<number[]>([])
  const motionTokenRef = useRef<number>(0)
  const exitSeqRef = useRef<number>(0)

  // Tracks are displayed in reverse order of project.tracks (last element at the top).
  const displayedTracks = useMemo(() => [...project.tracks].reverse(), [project.tracks])

  const assetById = useMemo(
    () => new Map(project.assets.map((asset) => [asset.id, asset])),
    [project.assets]
  )

  const selectedSet = useMemo(() => new Set(selection), [selection])
  const highlightedSet = useMemo(() => new Set(highlighted), [highlighted])

  const clearAllMotions = useCallback(() => {
    for (const timer of motionTimersRef.current) window.clearTimeout(timer)
    motionTimersRef.current = []
    setClipMotions((prev) => (prev.size > 0 ? new Map() : prev))
    setExitClips((prev) => (prev.length > 0 ? [] : prev))
  }, [])

  // Detect splits, newly added clips, and deletions from editor commits (never on project load or zoom).
  useEffect(() => {
    prevProjectRef.current = editor.project
    const unsubscribe = editor.subscribe(({ project: next, replaced }) => {
      const prev = prevProjectRef.current
      prevProjectRef.current = next

      if (replaced) {
        clearAllMotions()
        return
      }

      const prevById = new Map<string, { clip: Clip; trackId: string }>()
      for (const track of prev.tracks) {
        for (const clip of track.clips) prevById.set(clip.id, { clip, trackId: track.id })
      }

      const nextById = new Map<string, { clip: Clip; trackId: string }>()
      for (const track of next.tracks) {
        for (const clip of track.clips) nextById.set(clip.id, { clip, trackId: track.id })
      }

      const added = new Map<string, ClipMotion>()
      for (const track of next.tracks) {
        for (let i = 0; i < track.clips.length; i++) {
          const clip = track.clips[i]!
          if (prevById.has(clip.id)) continue

          const left = i > 0 ? track.clips[i - 1] : undefined
          const prevLeft = left ? prevById.get(left.id) : undefined
          const isSplitRight =
            left !== undefined &&
            prevLeft !== undefined &&
            prevLeft.trackId === track.id &&
            Math.abs(left.start - prevLeft.clip.start) <= EPS &&
            left.duration < prevLeft.clip.duration - EPS &&
            Math.abs(clip.start - clipEnd(left)) <= EPS &&
            Math.abs(clipEnd(clip) - clipEnd(prevLeft.clip)) <= EPS &&
            clip.kind === prevLeft.clip.kind

          if (isSplitRight) {
            added.set(left.id, 'split-left')
            added.set(clip.id, 'split-right')
          } else {
            added.set(clip.id, 'enter')
          }
        }
      }

      const removed: ExitClip[] = []
      for (const [id, { clip, trackId }] of prevById) {
        if (!nextById.has(id)) {
          removed.push({
            id: `${id}:${++exitSeqRef.current}`,
            trackId,
            kind: clip.kind,
            start: clip.start,
            duration: clip.duration
          })
        }
      }

      if (added.size > 0) {
        const token = ++motionTokenRef.current
        const keys = [...added.keys()]
        setClipMotions((current) => {
          const merged = new Map(current)
          for (const [id, motion] of added) merged.set(id, { motion, token })
          return merged
        })
        const timer = window.setTimeout(() => {
          motionTimersRef.current = motionTimersRef.current.filter((t) => t !== timer)
          setClipMotions((current) => {
            const nextMap = new Map(current)
            let changed = false
            for (const id of keys) {
              if (nextMap.get(id)?.token === token) {
                nextMap.delete(id)
                changed = true
              }
            }
            return changed ? nextMap : current
          })
        }, 240)
        motionTimersRef.current.push(timer)
      }

      if (removed.length > 0) {
        const removedIds = new Set(removed.map((item) => item.id))
        setExitClips((current) => [...current, ...removed])
        const timer = window.setTimeout(() => {
          motionTimersRef.current = motionTimersRef.current.filter((t) => t !== timer)
          setExitClips((current) => current.filter((item) => !removedIds.has(item.id)))
        }, 200)
        motionTimersRef.current.push(timer)
      }
    })

    return () => {
      unsubscribe()
      clearAllMotions()
    }
  }, [clearAllMotions])

  const firstSelected = useMemo(() => {
    const id = selection[0]
    return id ? findClip(project, id) : null
  }, [project, selection])

  const canDetachAudio = useMemo(() => {
    if (!firstSelected || firstSelected.clip.kind !== 'video' || firstSelected.track.locked) {
      return false
    }
    const asset = project.assets.find((a) => a.id === firstSelected.clip.assetId)
    return Boolean(asset?.hasAudio)
  }, [firstSelected, project.assets])

  const duration = useMemo(() => projectDuration(project), [project])

  const totalSeconds = useMemo(() => {
    const laneViewWidth = Math.max(200, viewportWidth - HEADER_WIDTH - GUTTER_LEFT)
    const minFromViewport = (laneViewWidth + 240) / zoom
    return Math.max(duration + 20, minFromViewport, 30)
  }, [duration, viewportWidth, zoom])

  const timelineWidthPx = Math.ceil(totalSeconds * zoom)

  const clientXToTime = useCallback(
    (clientX: number, currentZoom = useUi.getState().zoom) => {
      const origin = originRef.current
      if (!origin) return 0
      const rect = origin.getBoundingClientRect()
      return Math.max(0, (clientX - rect.left) / currentZoom)
    },
    []
  )

  const markZooming = useCallback(() => {
    clearAllMotions()
    setZooming(true)
    window.clearTimeout(zoomTimerRef.current)
    zoomTimerRef.current = window.setTimeout(() => setZooming(false), 180)
  }, [clearAllMotions])

  // Observe viewport size for ruler virtualization and total timeline width.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      setViewportWidth(w)
      const overscan = 400
      setVisibleWindow({
        startPx: Math.max(0, el.scrollLeft - overscan),
        endPx: el.scrollLeft + Math.max(0, w - HEADER_WIDTH) + overscan
      })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Apply pending scrollLeft synchronously after zoom changes so the anchor time stays fixed.
  useLayoutEffect(() => {
    const pending = pendingScrollLeftRef.current
    if (pending === null) return
    pendingScrollLeftRef.current = null
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = Math.max(0, pending)
    }
  }, [zoom])

  // Clear zoom timer on unmount.
  useEffect(() => () => window.clearTimeout(zoomTimerRef.current), [])

  // Non-passive wheel listener for Ctrl+wheel cursor-anchored zoom.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const origin = originRef.current
      if (!origin) return
      const oldZoom = useUi.getState().zoom
      const originRect = origin.getBoundingClientRect()
      const cursorTimelineX = e.clientX - originRect.left
      const timeUnderCursor = Math.max(0, cursorTimelineX / oldZoom)
      const cursorViewportX = cursorTimelineX - el.scrollLeft

      const factor = Math.exp(-e.deltaY * 0.0022)
      const nextZoom = clamp(oldZoom * factor, MIN_ZOOM, MAX_ZOOM)
      if (Math.abs(nextZoom - oldZoom) < 1e-4) return

      pendingScrollLeftRef.current = Math.max(0, timeUnderCursor * nextZoom - cursorViewportX)
      markZooming()
      setUi({ zoom: nextZoom })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [markZooming])

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const viewW = Math.max(0, el.clientWidth - HEADER_WIDTH)
    const overscan = 400
    setVisibleWindow((prev) => {
      if (el.scrollLeft >= prev.startPx + 120 && el.scrollLeft + viewW <= prev.endPx - 120) {
        return prev
      }
      return {
        startPx: Math.max(0, el.scrollLeft - overscan),
        endPx: el.scrollLeft + viewW + overscan
      }
    })
  }, [])

  // ---------- Zoom controls ----------

  const setZoomCentered = useCallback(
    (nextZoomRaw: number) => {
      const el = scrollRef.current
      const oldZoom = useUi.getState().zoom
      const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM)
      if (el) {
        const viewW = Math.max(0, el.clientWidth - HEADER_WIDTH - GUTTER_LEFT)
        const centerTime = (el.scrollLeft + viewW * 0.5) / oldZoom
        pendingScrollLeftRef.current = Math.max(0, centerTime * nextZoom - viewW * 0.5)
      }
      markZooming()
      setUi({ zoom: nextZoom })
    },
    [markZooming]
  )

  const handleFitZoom = useCallback(() => {
    const el = scrollRef.current
    const dur = projectDuration(project)
    const viewW = (el?.clientWidth ?? viewportWidth) - HEADER_WIDTH - GUTTER_LEFT - 32
    const nextZoom = dur > EPS && viewW > 0 ? clamp(viewW / dur, MIN_ZOOM, MAX_ZOOM) : DEFAULT_ZOOM
    pendingScrollLeftRef.current = 0
    markZooming()
    setUi({ zoom: nextZoom })
    if (el) el.scrollLeft = 0
  }, [project, viewportWidth, markZooming])

  // ---------- Ruler ticks (virtualized to visible window) ----------

  const rulerTicks = useMemo(() => {
    const majorStep = RULER_STEPS.find((s) => s * zoom >= 72) ?? RULER_STEPS[RULER_STEPS.length - 1]
    const subdivisions =
      majorStep === 15 ? 3 : majorStep === 0.5 || majorStep === 2 ? 4 : 5
    const minorStep = majorStep / subdivisions
    const showMinor = minorStep * zoom >= 8
    const showTenths = majorStep < 1

    const startTime = Math.max(0, Math.floor(visibleWindow.startPx / zoom / majorStep) * majorStep)
    const endTime = Math.min(
      totalSeconds,
      Math.ceil(visibleWindow.endPx / zoom / majorStep) * majorStep
    )

    const ticks: { time: number; left: number; major: boolean; label: string }[] = []
    const step = showMinor ? minorStep : majorStep
    const count = Math.ceil((endTime - startTime) / step) + 1

    for (let i = 0; i <= count; i++) {
      const t = startTime + i * step
      if (t > totalSeconds + EPS) break
      const major = !showMinor || i % subdivisions === 0
      ticks.push({
        time: t,
        left: t * zoom,
        major,
        label: major ? formatRulerTime(t, showTenths) : ''
      })
    }

    return ticks
  }, [zoom, visibleWindow, totalSeconds])

  // ---------- Scrubbing (ruler and empty timeline area) ----------

  const beginScrub = useCallback(
    (e: PointerEvent<HTMLDivElement>, deselectOnClick: boolean) => {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      scrubbingRef.current = {
        pointerId: e.pointerId,
        deselectOnClick,
        moved: false,
        startX: e.clientX
      }
      seek(clientXToTime(e.clientX))
    },
    [clientXToTime]
  )

  const moveScrub = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const session = scrubbingRef.current
      if (!session || session.pointerId !== e.pointerId) return
      if (Math.abs(e.clientX - session.startX) >= DRAG_THRESHOLD_PX) {
        session.moved = true
      }
      seek(clientXToTime(e.clientX))
    },
    [clientXToTime]
  )

  const endScrub = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const session = scrubbingRef.current
    if (!session || session.pointerId !== e.pointerId) return
    scrubbingRef.current = null
    if (session.deselectOnClick && !session.moved) {
      actions.select([])
    }
  }, [])

  const cancelScrub = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const session = scrubbingRef.current
    if (!session || session.pointerId !== e.pointerId) return
    scrubbingRef.current = null
  }, [])

  // ---------- Resolve track from pointer clientY ----------

  const resolveTrackAtY = useCallback(
    (clientY: number, neededKind: Track['kind']): { trackId: string; newPos: 'top' | 'bottom' | null } => {
      if (displayedTracks.length === 0) {
        return { trackId: 'new', newPos: neededKind === 'visual' ? 'top' : 'bottom' }
      }

      const firstEl = trackRowRefs.current.get(displayedTracks[0]!.id)
      const lastEl = trackRowRefs.current.get(displayedTracks[displayedTracks.length - 1]!.id)
      if (firstEl && neededKind === 'visual' && clientY < firstEl.getBoundingClientRect().top) {
        return { trackId: 'new', newPos: 'top' }
      }
      if (lastEl && neededKind === 'audio' && clientY > lastEl.getBoundingClientRect().bottom) {
        return { trackId: 'new', newPos: 'bottom' }
      }

      let closestId = displayedTracks[0]!.id
      let closestDist = Infinity
      for (const track of displayedTracks) {
        const el = trackRowRefs.current.get(track.id)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (clientY >= rect.top && clientY <= rect.bottom) {
          return { trackId: track.id, newPos: null }
        }
        const dist = Math.abs(clientY - (rect.top + rect.height / 2))
        if (dist < closestDist) {
          closestDist = dist
          closestId = track.id
        }
      }
      return { trackId: closestId, newPos: null }
    },
    [displayedTracks]
  )

  // ---------- Selección con recuadro ----------

  const clickLane = useCallback((clientX: number) => seek(clientXToTime(clientX)), [clientXToTime])
  const { box, handlers: boxHandlers } = useBoxSelect(scrollRef, gridRef, clickLane)
  const dragGhost = dragGhosts[0]

  // ---------- Clip click & drag ----------

  const handleClipPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>, clip: Clip, track: Track) => {
      if (e.button !== 0) return
      e.stopPropagation()

      if (track.locked) {
        actions.select([clip.id], e.ctrlKey || e.shiftKey)
        return
      }

      e.currentTarget.setPointerCapture(e.pointerId)
      const pointerTime = clientXToTime(e.clientX)
      const selected = useUi.getState().selection
      const companions =
        selected.includes(clip.id) && !e.ctrlKey && !e.shiftKey
          ? selected.flatMap((id) => {
              const found = id === clip.id ? null : findClip(editor.project, id)
              return found && !found.track.locked ? [found] : []
            })
          : []
      dragSessionRef.current = {
        group: [{ clip, track }, ...companions],
        move: null,
        pointerId: e.pointerId,
        clip,
        sourceTrack: track,
        startX: e.clientX,
        startY: e.clientY,
        grabOffsetSec: pointerTime - clip.start,
        active: false,
        ghost: null
      }
    },
    [clientXToTime]
  )

  const handleClipPointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== e.pointerId) return

      if (!session.active) {
        const dist = Math.hypot(e.clientX - session.startX, e.clientY - session.startY)
        if (dist < DRAG_THRESHOLD_PX) return
        session.active = true
        // Arrastrar un clip sin seleccionar lo selecciona, como en el explorador de archivos.
        if (!useUi.getState().selection.includes(session.clip.id)) actions.select([session.clip.id])
      }

      const currentZoom = useUi.getState().zoom
      const rawStart = Math.max(0, clientXToTime(e.clientX, currentZoom) - session.grabOffsetSec)
      const ids = session.group.map((member) => member.clip.id)

      let start = rawStart
      let guide: number | null = null
      if (useUi.getState().snapping) {
        const points = collectSnapPoints(project, ...ids)
        const snapped = snapMovePosition(rawStart, session.clip.duration, points, currentZoom)
        start = snapped.start
        guide = snapped.guide
      }

      const fps = project.settings.fps
      // El grupo frena entero cuando el primero de sus clips llega al principio.
      const earliest = Math.min(...session.group.map((member) => member.clip.start))
      const delta = Math.max(-earliest, Math.max(0, snapFrame(start, fps)) - session.clip.start)
      const neededKind = trackKindForClip(session.clip.kind)
      let { trackId, newPos } = resolveTrackAtY(e.clientY, neededKind)
      const many = session.group.length > 1
      // Un grupo no crea pistas nuevas: se queda en la suya.
      if (many && trackId === 'new') {
        trackId = session.sourceTrack.id
        newPos = null
      }

      const lanes = project.tracks.filter((t) => t.kind === neededKind).map((t) => t.id)
      const over = trackId === 'new' ? -1 : lanes.indexOf(trackId)
      const offset = over < 0 ? 0 : over - lanes.indexOf(session.sourceTrack.id)

      const ghosts: DragGhost[] = session.group.map(({ clip, track }, i) => {
        const to =
          i === 0 ? trackId : track.kind === neededKind ? (lanes[lanes.indexOf(track.id) + offset] ?? '') : track.id
        const at = Math.max(0, snapFrame(clip.start + delta, fps))
        const target = project.tracks.find((t) => t.id === to)
        const invalid =
          to !== 'new' &&
          (!target ||
            target.kind !== trackKindForClip(clip.kind) ||
            target.locked ||
            target.clips.some(
              (c) => !ids.includes(c.id) && at < clipEnd(c) - EPS && at + clip.duration > c.start + EPS
            ))
        return { clipId: clip.id, clip, start: at, targetTrackId: to, newTrackPosition: i === 0 ? newPos : null, invalid }
      })
      // Si uno no cabe, no se mueve ninguno.
      if (ghosts.some((g) => g.invalid)) for (const g of ghosts) g.invalid = true

      session.ghost = ghosts[0]!
      session.move = { delta, trackOffset: offset }
      setDragGhosts(ghosts)
      setSnapGuide(guide)
    },
    [clientXToTime, project, resolveTrackAtY]
  )

  const handleClipPointerUp = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current
    if (!session || session.pointerId !== e.pointerId) return
    dragSessionRef.current = null
    setDragGhosts([])
    setSnapGuide(null)

    if (!session.active) {
      actions.select([session.clip.id], e.ctrlKey || e.shiftKey)
      return
    }

    const ghost = session.ghost
    if (!ghost || ghost.invalid) return

    if (session.group.length > 1 && session.move) {
      const { delta, trackOffset } = session.move
      if (Math.abs(delta) > EPS || trackOffset) {
        run('timeline.moveClips', { clipIds: session.group.map((member) => member.clip.id), delta, trackOffset })
      }
      return
    }

    const sameTrack = ghost.targetTrackId === session.sourceTrack.id
    const sameStart = Math.abs(ghost.start - session.clip.start) <= EPS
    if (sameTrack && sameStart) return

    run('clip.move', {
      clipId: session.clip.id,
      start: ghost.start,
      trackId: ghost.targetTrackId
    })
  }, [])

  const handleClipPointerCancel = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current
    if (!session || session.pointerId !== e.pointerId) return
    dragSessionRef.current = null
    setDragGhosts([])
    setSnapGuide(null)
  }, [])

  // ---------- Clip trim handles ----------

  const handleTrimPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>, clip: Clip, track: Track, edge: 'start' | 'end') => {
      if (e.button !== 0 || track.locked) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)

      const fps = project.settings.fps
      const minDur = 1 / fps
      const oldEnd = clipEnd(clip)
      const usesSource = clip.kind === 'video' || clip.kind === 'audio'
      const asset = project.assets.find((a) => a.id === clip.assetId)

      let minBound: number
      let maxBound: number
      if (edge === 'start') {
        const prevEnd = track.clips
          .filter((c) => c.id !== clip.id && clipEnd(c) <= clip.start + EPS)
          .reduce((max, c) => Math.max(max, clipEnd(c)), 0)
        const sourceMinStart = usesSource ? snapFrame(clip.start - clip.sourceIn / clip.speed, fps) : 0
        minBound = Math.max(0, prevEnd, sourceMinStart)
        maxBound = Math.max(minBound, oldEnd - minDur)
      } else {
        const nextStart = track.clips
          .filter((c) => c.id !== clip.id && c.start >= oldEnd - EPS)
          .reduce((min, c) => Math.min(min, c.start), Infinity)
        const sourceMaxEnd =
          usesSource && asset
            ? clip.start + (asset.duration - clip.sourceIn) / clip.speed
            : Infinity
        minBound = clip.start + minDur
        maxBound = Math.max(minBound, Math.min(nextStart, sourceMaxEnd))
      }

      const pointerTime = clientXToTime(e.clientX)
      const edgeTime = edge === 'start' ? clip.start : oldEnd
      const initialPreview: TrimPreview = { clipId: clip.id, start: clip.start, end: oldEnd }

      trimSessionRef.current = {
        pointerId: e.pointerId,
        clip,
        track,
        edge,
        grabOffsetSec: pointerTime - edgeTime,
        minBound,
        maxBound,
        preview: initialPreview
      }
      setTrimPreview(initialPreview)
    },
    [clientXToTime, project]
  )

  const handleTrimPointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const session = trimSessionRef.current
      if (!session || session.pointerId !== e.pointerId) return

      const currentZoom = useUi.getState().zoom
      const fps = project.settings.fps
      const rawTime = Math.max(0, clientXToTime(e.clientX, currentZoom) - session.grabOffsetSec)

      let candidate = rawTime
      let guide: number | null = null
      if (useUi.getState().snapping) {
        const points = collectSnapPoints(project, session.clip.id)
        const snapped = snapEdgePosition(
          rawTime,
          points,
          currentZoom,
          session.minBound,
          session.maxBound
        )
        candidate = snapped.time
        guide = snapped.guide
      }

      const clamped = clamp(candidate, session.minBound, session.maxBound)
      let quantized = snapFrame(clamped, fps)
      if (quantized < session.minBound - EPS) {
        quantized = Math.ceil(session.minBound * fps - EPS) / fps
      }
      if (quantized > session.maxBound + EPS) {
        quantized = Math.floor(session.maxBound * fps + EPS) / fps
      }
      quantized = clamp(quantized, session.minBound, session.maxBound)

      const nextPreview: TrimPreview =
        session.edge === 'start'
          ? { clipId: session.clip.id, start: quantized, end: clipEnd(session.clip) }
          : { clipId: session.clip.id, start: session.clip.start, end: quantized }

      session.preview = nextPreview
      setTrimPreview(nextPreview)
      setSnapGuide(guide)
    },
    [clientXToTime, project]
  )

  const handleTrimPointerUp = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const session = trimSessionRef.current
    if (!session || session.pointerId !== e.pointerId) return
    trimSessionRef.current = null
    setTrimPreview(null)
    setSnapGuide(null)

    if (session.edge === 'start') {
      if (Math.abs(session.preview.start - session.clip.start) > EPS) {
        run('clip.trim', { clipId: session.clip.id, start: session.preview.start })
      }
    } else {
      if (Math.abs(session.preview.end - clipEnd(session.clip)) > EPS) {
        run('clip.trim', { clipId: session.clip.id, end: session.preview.end })
      }
    }
  }, [])

  const handleTrimPointerCancel = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const session = trimSessionRef.current
    if (!session || session.pointerId !== e.pointerId) return
    trimSessionRef.current = null
    setTrimPreview(null)
    setSnapGuide(null)
  }, [])

  // ---------- Asset drag & drop from Library ----------

  const handleLaneDragOver = useCallback(
    (e: DragEvent<HTMLDivElement>, track: Track | null) => {
      if (e.dataTransfer.types.includes(TRANSITION_MIME)) {
        e.preventDefault()
        e.stopPropagation()
        const target = track && cutAt(track, clientXToTime(e.clientX), useUi.getState().zoom)
        e.dataTransfer.dropEffect = target ? 'copy' : 'none'
        setTransitionDrop((previous) => (previous && previous.clipId === (target?.id ?? null) ? previous : { clipId: target?.id ?? null }))
        return
      }
      if (!e.dataTransfer.types.includes(ASSET_MIME) && !e.dataTransfer.types.includes(SOUND_MIME)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'copy'

      const rawTime = clientXToTime(e.clientX)
      let dropTime = rawTime
      let guide: number | null = null
      if (useUi.getState().snapping) {
        const points = collectSnapPoints(project)
        const snapped = snapEdgePosition(rawTime, points, useUi.getState().zoom, 0, Infinity)
        dropTime = snapped.time
        guide = snapped.guide
      }
      const snappedTime = Math.max(0, snapFrame(dropTime, project.settings.fps))
      setAssetDrop({ time: snappedTime, trackId: track?.id ?? null, valid: Boolean(track && !track.locked) })
      setSnapGuide(guide)
    },
    [clientXToTime, project]
  )

  const handleLaneDrop = useCallback(
    (e: DragEvent<HTMLDivElement>, track: Track | null) => {
      const transition = e.dataTransfer.getData(TRANSITION_MIME)
      if (transition) {
        e.preventDefault()
        e.stopPropagation()
        setTransitionDrop(null)
        const target = track && cutAt(track, clientXToTime(e.clientX), useUi.getState().zoom)
        if (target) actions.dropTransition(target.id, transition)
        return
      }

      const assetId = e.dataTransfer.getData(ASSET_MIME)
      const soundId = e.dataTransfer.getData(SOUND_MIME)
      if (!assetId && !soundId) return
      e.preventDefault()
      e.stopPropagation()
      setAssetDrop(null)
      setSnapGuide(null)

      const rawTime = clientXToTime(e.clientX)
      let dropTime = rawTime
      if (useUi.getState().snapping) {
        const points = collectSnapPoints(project)
        dropTime = snapEdgePosition(rawTime, points, useUi.getState().zoom, 0, Infinity).time
      }
      const start = Math.max(0, snapFrame(dropTime, project.settings.fps))

      if (soundId) {
        // En una pista de audio libre se respeta; si no, va a la primera que tenga sitio.
        const length = findSound(soundId)?.duration ?? 0
        const fits = track?.kind === 'audio' && !track.locked && !overlapsTrack(track, start, length)
        void actions.addSound(soundId, fits ? { start, trackId: track.id } : { start })
        return
      }

      const asset = project.assets.find((a) => a.id === assetId)
      let targetTrackId: string | undefined
      if (track && asset && !track.locked) {
        const neededKind = trackKindForClip(asset.kind)
        const clipDuration = asset.kind === 'image' ? 5 : asset.duration
        if (track.kind === neededKind && !overlapsTrack(track, start, clipDuration)) {
          targetTrackId = track.id
        }
      }

      actions.addToTimeline(assetId, targetTrackId ? { start, trackId: targetTrackId } : { start })
    },
    [clientXToTime, project]
  )

  const handleScrollDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setAssetDrop(null)
      setSnapGuide(null)
      setTransitionDrop(null)
    }
  }, [])

  // ---------- Markers ----------

  const handleMarkerClick = useCallback((marker: Marker) => {
    seek(marker.time)
  }, [])

  const handleMarkerContextMenu = useCallback(
    (e: MouseEvent<HTMLButtonElement>, marker: Marker) => {
      e.preventDefault()
      e.stopPropagation()
      run('marker.remove', { markerId: marker.id })
    },
    []
  )

  const rowCount = displayedTracks.length
  const gridTemplateRows = `var(--tl-ruler-h) repeat(${rowCount}, var(--tl-track-h)) auto minmax(20px, 1fr)`

  return (
    <section className={`tl ${zooming ? 'tl-zooming' : ''} ${compact ? 'tl-compact' : ''}`} aria-label="Línea de tiempo">
      <div className="tl-toolbar">
        <Tip
          title="Cortar"
          text="Divide el clip seleccionado o los que cruzan el cabezal."
          keys="S"
          demo={<ToolDemo kind="split" />}
          below
        >
          <button
            type="button"
            className="btn ghost icon"
            onClick={actions.split}
            aria-label="Cortar"
          >
            <Scissors size={15} />
          </button>
        </Tip>

        <Tip
          title="Borrar"
          text="Elimina los clips seleccionados dejando el espacio libre."
          keys="Supr"
          demo={<ToolDemo kind="delete" />}
          below
        >
          <button
            type="button"
            className="btn ghost icon danger"
            disabled={selection.length === 0}
            onClick={() => actions.remove(false)}
            aria-label="Borrar"
          >
            <Trash size={15} />
          </button>
        </Tip>

        <Tip
          title="Borrar y juntar"
          text="Elimina los clips seleccionados y corre los siguientes para cerrar el hueco."
          keys="Mayús+Supr"
          demo={<ToolDemo kind="ripple" />}
          below
        >
          <button
            type="button"
            className="btn ghost icon danger"
            disabled={selection.length === 0}
            onClick={() => actions.remove(true)}
            aria-label="Borrar y juntar"
          >
            <Delete size={15} />
          </button>
        </Tip>

        <Tip
          title="Duplicar"
          text="Crea una copia del clip seleccionado a continuación."
          keys="Ctrl+D"
          demo={<ToolDemo kind="duplicate" />}
          below
        >
          <button
            type="button"
            className="btn ghost icon"
            disabled={selection.length === 0}
            onClick={actions.duplicate}
            aria-label="Duplicar"
          >
            <Copy size={15} />
          </button>
        </Tip>

        <span className="divider" />

        <Tip
          title="Separar audio"
          text="Extrae el audio del clip de video seleccionado a una pista propia."
          demo={<ToolDemo kind="detach" />}
          below
        >
          <button
            type="button"
            className="btn ghost icon"
            disabled={!canDetachAudio}
            onClick={() => actions.detachAudio()}
            aria-label="Separar audio"
          >
            <AudioLines size={15} />
          </button>
        </Tip>

        <Tip
          title="Quitar silencios"
          text="Detecta y recorta automáticamente las pausas sin sonido del clip seleccionado."
          demo={<ToolDemo kind="silences" />}
          below
        >
          <button
            type="button"
            className="btn ghost icon"
            disabled={selection.length === 0 || busy !== null}
            onClick={() => void actions.cutSilences()}
            aria-label="Quitar silencios"
          >
            <AudioWaveform size={15} />
          </button>
        </Tip>

        <Tip
          title="Separar escenas"
          text="Busca los cambios de plano del clip de video seleccionado y lo corta en cada uno."
          demo={<ToolDemo kind="scenes" />}
          below
        >
          <button
            type="button"
            className="btn ghost icon"
            disabled={selection.length === 0 || busy !== null}
            onClick={() => void actions.splitScenes()}
            aria-label="Separar escenas"
          >
            <SquareSplitHorizontal size={15} />
          </button>
        </Tip>

        <span className="divider" />

        <Tip
          title="Marcador"
          text="Añade un marcador en la posición actual del cabezal."
          keys="M"
          demo={<ToolDemo kind="marker" />}
          below
        >
          <button
            type="button"
            className="btn ghost icon"
            onClick={() => void run('marker.add', { time: currentTime() })}
            aria-label="Marcador"
          >
            <Bookmark size={15} />
          </button>
        </Tip>

        <Tip
          title="Imán"
          text="Ajusta clips a bordes, marcadores y al cabezal al mover o recortar."
          demo={<ToolDemo kind="snap" />}
          below
        >
          <button
            type="button"
            className={`btn ghost icon ${snapping ? 'active' : ''}`}
            aria-pressed={snapping}
            onClick={() => setUi({ snapping: !snapping })}
            aria-label="Imán"
          >
            <Magnet size={15} />
          </button>
        </Tip>

        <span className="spacer" />

        {selection.length > 1 && (
          <span className="tl-count" role="status">
            {selection.length} clips seleccionados
          </span>
        )}

        <MasterVolume />

        <div className="tl-zoom-controls">
          <Tip title={compact ? 'Pistas normales' : 'Pistas compactas'} text="Con pistas más bajas caben más a la vez." below>
            <button
              type="button"
              className={`btn ghost icon ${compact ? 'active' : ''}`}
              onClick={toggleCompact}
              aria-label="Pistas compactas"
              aria-pressed={compact}
            >
              <Rows3 size={14} />
            </button>
          </Tip>
          <Tip
            title="Alejar"
            text="Reduce la escala para ver más duración del video."
            below
          >
            <button
              type="button"
              className="btn ghost icon"
              disabled={zoom <= MIN_ZOOM + 0.01}
              onClick={() => setZoomCentered(zoom / 1.35)}
              aria-label="Alejar"
            >
              <Minus size={14} />
            </button>
          </Tip>

          <input
            type="range"
            className="tl-zoom-slider"
            min={0}
            max={1}
            step={0.005}
            value={zoomToSlider(zoom)}
            onChange={(e) => setZoomCentered(sliderToZoom(Number(e.target.value)))}
            aria-label="Escala de la línea de tiempo"
          />

          <Tip
            title="Acercar"
            text="Amplía la escala para editar con más precisión."
            below
          >
            <button
              type="button"
              className="btn ghost icon"
              disabled={zoom >= MAX_ZOOM - 0.01}
              onClick={() => setZoomCentered(zoom * 1.35)}
              aria-label="Acercar"
            >
              <Plus size={14} />
            </button>
          </Tip>

          <Tip
            title="Ajustar"
            text="Encaja toda la duración del video en el ancho visible."
            below
          >
            <button
              type="button"
              className="btn ghost tl-fit-btn"
              onClick={handleFitZoom}
            >
              <Maximize2 size={13} />
              Ajustar
            </button>
          </Tip>
        </div>
      </div>

      <div
        className="tl-scroll"
        ref={scrollRef}
        onScroll={handleScroll}
        onDragLeave={handleScrollDragLeave}
      >
        <div
          ref={gridRef}
          className="tl-grid"
          style={{
            gridTemplateRows,
            width: `${HEADER_WIDTH + GUTTER_LEFT + timelineWidthPx + 40}px`
          }}
        >
          {/* Sticky top-left corner */}
          <div className="tl-corner">
            <span className="tl-corner-label">Pistas</span>
          </div>

          {/* Sticky time ruler */}
          <div
            className="tl-ruler"
            onPointerDown={(e) => beginScrub(e, false)}
            onPointerMove={moveScrub}
            onPointerUp={endScrub}
            onPointerCancel={cancelScrub}
          >
            <div className="tl-coord" ref={originRef}>
              {rulerTicks.map((tick) => (
                <div
                  key={tick.time.toFixed(4)}
                  className={`tl-tick ${tick.major ? 'major' : 'minor'}`}
                  style={{ left: `${tick.left}px` }}
                >
                  {tick.major && <span className="tl-tick-label">{tick.label}</span>}
                </div>
              ))}

              {project.markers.map((marker) => (
                <button
                  key={marker.id}
                  type="button"
                  className="tl-marker hexagon"
                  style={{ left: `${marker.time * zoom}px` }}
                  title={`${marker.label ? `${marker.label} · ` : ''}${formatShortTime(marker.time)} (clic derecho para quitar)`}
                  aria-label={`Marcador en ${formatShortTime(marker.time)}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => handleMarkerClick(marker)}
                  onContextMenu={(e) => handleMarkerContextMenu(e, marker)}
                />
              ))}
            </div>
          </div>

          {/* Track rows (reverse order of project.tracks) */}
          {displayedTracks.map((track, idx) => {
            const gridRow = idx + 2
            const isDropTarget = Boolean(assetDrop?.valid && assetDrop.trackId === track.id)
            const ghostsHere = dragGhosts.filter((g) => g.targetTrackId === track.id)

            return (
              <Fragment key={track.id}>
                <TrackHeader track={track} gridRow={gridRow} />
                <div
                  ref={(el) => {
                    if (el) trackRowRefs.current.set(track.id, el)
                    else trackRowRefs.current.delete(track.id)
                  }}
                  className={`tl-track-lane ${track.kind} ${track.locked ? 'locked' : ''} ${isDropTarget ? 'drop-target' : ''}`}
                  style={{ gridRow }}
                  {...boxHandlers}
                  onDragOver={(e) => handleLaneDragOver(e, track)}
                  onDrop={(e) => handleLaneDrop(e, track)}
                >
                  <div className="tl-coord">
                    {exitClips
                      .filter((ex) => ex.trackId === track.id)
                      .map((ex) => (
                        <div
                          key={ex.id}
                          className="tl-clip-exit"
                          style={
                            {
                              left: `${ex.start * zoom}px`,
                              width: `${Math.max(4, ex.duration * zoom)}px`,
                              '--exit-color': CLIP_KIND_COLOR[ex.kind]
                            } as CSSProperties
                          }
                          aria-hidden="true"
                        />
                      ))}

                    {track.clips.map((clip) => (
                      <ClipItem
                        key={clip.id}
                        clip={clip}
                        track={track}
                        asset={clip.assetId ? assetById.get(clip.assetId) : undefined}
                        zoom={zoom}
                        selected={selectedSet.has(clip.id)}
                        highlighted={highlightedSet.has(clip.id)}
                        motion={clipMotions.get(clip.id)?.motion}
                        isDragging={dragGhosts.some((g) => g.clipId === clip.id)}
                        trimPreview={trimPreview?.clipId === clip.id ? trimPreview : null}
                        onClipPointerDown={handleClipPointerDown}
                        onClipPointerMove={handleClipPointerMove}
                        onClipPointerUp={handleClipPointerUp}
                        onClipPointerCancel={handleClipPointerCancel}
                        onTrimPointerDown={handleTrimPointerDown}
                        onTrimPointerMove={handleTrimPointerMove}
                        onTrimPointerUp={handleTrimPointerUp}
                        onTrimPointerCancel={handleTrimPointerCancel}
                      />
                    ))}

                    {transitionDrop !== null &&
                      track.kind === 'visual' &&
                      !track.locked &&
                      track.clips.map((clip, i) => {
                        const previous = track.clips[i - 1]
                        const joined = previous !== undefined && Math.abs(previous.start + previous.duration - clip.start) < 0.05
                        const target = transitionDrop.clipId === clip.id
                        if (!joined && !target) return null
                        return (
                          <div key={`cut-${clip.id}`} className={`tl-cut ${target ? 'target' : ''}`} style={{ left: `${clip.start * zoom}px` }} aria-hidden="true">
                            {target && <span className="tl-cut-zone" style={{ width: `${Math.min(0.6, clip.duration / 2) * zoom}px` }} />}
                            <span className="tl-cut-hex hexagon" />
                          </div>
                        )
                      })}

                    {ghostsHere.map((ghost) => (
                      <div
                        key={ghost.clipId}
                        className={`tl-ghost kind-${ghost.clip.kind} ${ghost.invalid ? 'invalid' : ''}`}
                        style={{
                          left: `${ghost.start * zoom}px`,
                          width: `${Math.max(4, ghost.clip.duration * zoom)}px`
                        }}
                        aria-hidden="true"
                      >
                        <span className="tl-ghost-name">{ghost.clip.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </Fragment>
            )
          })}

          {/* New visual track ghost indicator at the top */}
          {dragGhost?.targetTrackId === 'new' && dragGhost.newTrackPosition === 'top' && (
            <div className="tl-new-track-ghost top" style={{ gridRow: 2 }} aria-hidden="true">
              <div className="tl-coord">
                <div
                  className={`tl-ghost kind-${dragGhost.clip.kind} new-track`}
                  style={{
                    left: `${dragGhost.start * zoom}px`,
                    width: `${Math.max(4, dragGhost.clip.duration * zoom)}px`
                  }}
                >
                  <span className="tl-ghost-name">+ Nueva pista · {dragGhost.clip.name}</span>
                </div>
              </div>
            </div>
          )}

          {/* Add track buttons row */}
          <div className="tl-add-tracks" style={{ gridRow: rowCount + 2 }}>
            <button
              type="button"
              className="btn ghost tl-add-btn"
              title="Añadir una nueva pista visual encima"
              onClick={() => void run('track.add', { kind: 'visual' })}
            >
              <Plus size={13} />
              <Film size={13} />
              <span>Video</span>
            </button>
            <button
              type="button"
              className="btn ghost tl-add-btn"
              title="Añadir una nueva pista de audio debajo"
              onClick={() => void run('track.add', { kind: 'audio' })}
            >
              <Plus size={13} />
              <Music size={13} />
              <span>Audio</span>
            </button>
          </div>

          <div
            className="tl-add-lane"
            style={{ gridRow: rowCount + 2 }}
            {...boxHandlers}
            onDragOver={(e) => handleLaneDragOver(e, null)}
            onDrop={(e) => handleLaneDrop(e, null)}
          >
            {dragGhost?.targetTrackId === 'new' && dragGhost.newTrackPosition === 'bottom' && (
              <div className="tl-coord" aria-hidden="true">
                <div
                  className={`tl-ghost kind-${dragGhost.clip.kind} new-track`}
                  style={{
                    left: `${dragGhost.start * zoom}px`,
                    width: `${Math.max(4, dragGhost.clip.duration * zoom)}px`
                  }}
                >
                  <span className="tl-ghost-name">+ Nueva pista · {dragGhost.clip.name}</span>
                </div>
              </div>
            )}
          </div>

          {/* Filler row extending to bottom of timeline */}
          <div className="tl-filler-header" style={{ gridRow: rowCount + 3 }} />
          <div
            className="tl-filler-lane"
            style={{ gridRow: rowCount + 3 }}
            {...boxHandlers}
            onDragOver={(e) => handleLaneDragOver(e, null)}
            onDrop={(e) => handleLaneDrop(e, null)}
          />

          {box && <div className="tl-box" style={box} aria-hidden="true" />}

          {/* Vertical snap guide */}
          {snapGuide !== null && (
            <div
              className="tl-snap-layer"
              style={{ gridRow: `1 / ${rowCount + 4}` }}
              aria-hidden="true"
            >
              <div className="tl-coord">
                <div className="tl-snap-guide" style={{ left: `${snapGuide * zoom}px` }} />
              </div>
            </div>
          )}

          {/* Asset drop vertical line */}
          {assetDrop !== null && (
            <div
              className="tl-drop-layer"
              style={{ gridRow: `1 / ${rowCount + 4}` }}
              aria-hidden="true"
            >
              <div className="tl-coord">
                <div className="tl-drop-line" style={{ left: `${assetDrop.time * zoom}px` }} />
              </div>
            </div>
          )}

          {/* Isolated playhead (sole usePlayer subscriber) */}
          <Playhead zoom={zoom} scrollRef={scrollRef} rowCount={rowCount} />
        </div>
      </div>
    </section>
  )
}
