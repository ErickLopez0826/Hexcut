/** Acciones de los menús contextuales de clips y pistas. */
import { ArrowDown, AudioLines, ArrowUp, ClipboardPaste, Copy, CopyPlus, Crop, Eraser, Music, Scissors, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import { findClip, type Track } from '../../core/model.ts'
import { actions, editor, run, setUi, useUi } from '../app.ts'
import type { MenuItem } from './Menu.tsx'

export function clipMenu(clipId: string): MenuItem[] {
  const found = findClip(editor.project, clipId)
  if (!found) return []
  const { clip, track } = found
  if (!useUi.getState().selection.includes(clipId)) actions.select([clipId])
  const { selection } = useUi.getState()
  const many = selection.length > 1
  const locked = track.locked
  const asset = editor.project.assets.find((a) => a.id === clip.assetId)
  const decorated = selection.some((id) => {
    const c = findClip(editor.project, id)?.clip
    return c && (c.filter !== 'none' || c.effects.length > 0 || c.transition !== null || c.animation !== null)
  })

  const guarded = selection.every((id) => findClip(editor.project, id)?.clip.aiLock)

  return [
    { label: 'Cortar en el cabezal', icon: <Scissors size={14} />, keys: 'S', disabled: locked, run: () => actions.split() },
    { label: many ? `Copiar ${selection.length} clips` : 'Copiar', icon: <Copy size={14} />, keys: 'Ctrl+C', run: () => actions.copy() },
    { label: 'Pegar en el cabezal', icon: <ClipboardPaste size={14} />, keys: 'Ctrl+V', disabled: !actions.canPaste(), run: () => actions.paste() },
    { label: many ? `Duplicar ${selection.length} clips` : 'Duplicar', icon: <CopyPlus size={14} />, keys: 'Ctrl+D', disabled: locked, run: () => actions.duplicate() },
    'separator',
    ...(clip.kind === 'video' || clip.kind === 'image'
      ? ([{ label: 'Recortar imagen…', icon: <Crop size={14} />, disabled: locked, run: () => setUi({ cropClipId: clipId }) }] satisfies MenuItem[])
      : []),
    ...(clip.kind === 'video' && asset?.hasAudio
      ? ([{ label: 'Separar audio', icon: <Music size={14} />, disabled: locked, run: () => actions.detachAudio(clipId) }] satisfies MenuItem[])
      : []),
    ...((clip.kind === 'video' || clip.kind === 'audio') && asset?.hasAudio
      ? ([{ label: 'Separar voces de música y ruido', icon: <AudioLines size={14} />, disabled: locked, run: () => void actions.separateAudio(clipId) }] satisfies MenuItem[])
      : []),
    {
      label: 'Quitar filtro, efectos y transición',
      icon: <Eraser size={14} />,
      disabled: locked || !decorated,
      run: () => void run('clip.update', { clipIds: selection, filter: 'none', effects: [], transition: null, animation: null })
    },
    {
      label: guarded ? 'Permitir que la IA lo cambie' : many ? `Proteger ${selection.length} clips de la IA` : 'Proteger de la IA',
      icon: guarded ? <ShieldOff size={14} /> : <ShieldCheck size={14} />,
      run: () => actions.setAiProtection({ clipIds: selection }, !guarded)
    },
    'separator',
    { label: many ? `Eliminar ${selection.length} clips` : 'Eliminar', icon: <Trash2 size={14} />, keys: 'Supr', danger: true, disabled: locked, run: () => actions.remove() },
    { label: 'Eliminar y cerrar el hueco', icon: <Trash2 size={14} />, keys: 'Mayús+Supr', danger: true, disabled: locked, run: () => actions.remove(true) }
  ]
}

export function trackMenu(track: Track, rename: () => void): MenuItem[] {
  const tracks = editor.project.tracks
  const index = tracks.findIndex((t) => t.id === track.id)
  // En pantalla la capa de arriba es la última de la lista.
  const canMove = (step: number) => tracks[index + step]?.kind === track.kind
  const move = (step: number) => void run('track.update', { trackId: track.id, index: index + step })
  return [
    { label: 'Renombrar pista', run: rename },
    {
      label: track.aiLock ? 'Permitir que la IA la cambie' : 'Proteger la pista de la IA',
      icon: track.aiLock ? <ShieldOff size={14} /> : <ShieldCheck size={14} />,
      run: () => actions.setAiProtection({ trackId: track.id }, !track.aiLock)
    },
    { label: 'Subir pista', icon: <ArrowUp size={14} />, disabled: !canMove(1), run: () => move(1) },
    { label: 'Bajar pista', icon: <ArrowDown size={14} />, disabled: !canMove(-1), run: () => move(-1) },
    { label: 'Pegar en el cabezal', icon: <ClipboardPaste size={14} />, keys: 'Ctrl+V', disabled: !actions.canPaste(), run: () => actions.paste() },
    'separator',
    {
      label: track.clips.length ? `Quitar pista y sus ${track.clips.length} clips` : 'Quitar pista',
      icon: <Trash2 size={14} />,
      danger: true,
      run: () => void run('track.remove', { trackId: track.id })
    }
  ]
}
