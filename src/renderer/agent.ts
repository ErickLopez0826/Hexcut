/** Atiende las peticiones de la IA que llegan por MCP. */
import { INTERNAL_COMMANDS, type CommandName } from '../core/commands.ts'
import { clipEnd, findClip, projectDuration, type Clip, type Project } from '../core/model.ts'
import { findSound } from '../core/catalog/sounds.ts'
import { assertAiMayEdit } from '../core/guard.ts'
import type { AgentResponse } from '../shared/ipc.ts'
import { actions, bridge, currentTime, editor, engine, importAsset, pool, seek, setUi, splitAt, useUi } from './app.ts'
import { Compositor } from './engine/compositor.ts'
import { renderSheet } from './engine/export.ts'

const json = (value: unknown): AgentResponse => ({ text: JSON.stringify(value) })
const round = (n: number) => Math.round(n * 1000) / 1000

/** Solo lo que difiere de los valores por defecto, para no llenar el contexto de la IA. */
function brief(clip: Clip) {
  const t = clip.transform
  return {
    id: clip.id,
    kind: clip.kind,
    name: clip.name,
    start: round(clip.start),
    end: round(clipEnd(clip)),
    ...(clip.assetId && { assetId: clip.assetId, sourceIn: round(clip.sourceIn) }),
    ...(clip.speed !== 1 && { speed: clip.speed }),
    ...(clip.fit !== 'contain' && { fit: clip.fit }),
    ...((t.x || t.y || t.scale !== 1 || t.rotation || t.opacity !== 1) && { transform: t }),
    ...(clip.filter !== 'none' && { filter: clip.filter, ...(clip.filterAmount !== 1 && { filterAmount: clip.filterAmount }) }),
    ...(clip.effects.length && { effects: clip.effects }),
    ...(clip.animation && { animation: clip.animation }),
    ...(Object.values(clip.crop).some(Boolean) && { crop: clip.crop }),
    ...(clip.muted && { muted: true }),
    ...(clip.volume !== 1 && { volume: clip.volume }),
    ...(clip.fadeIn && { fadeIn: clip.fadeIn }),
    ...(clip.fadeOut && { fadeOut: clip.fadeOut }),
    ...(clip.text && { text: clip.text.content }),
    ...(clip.transition && { transition: clip.transition }),
    ...(Object.keys(clip.keyframes).length && { animated: Object.keys(clip.keyframes) })
  }
}

function summary(project: Project, detail: boolean) {
  return {
    name: project.name,
    settings: project.settings,
    duration: round(projectDuration(project)),
    cursor: round(currentTime()),
    selection: useUi.getState().selection,
    assets: project.assets.map((a) => ({
      id: a.id,
      kind: a.kind,
      name: a.name,
      duration: round(a.duration),
      size: `${a.width}x${a.height}`,
      hasAudio: a.hasAudio
    })),
    tracks: project.tracks.map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      ...(t.muted && { muted: true }),
      ...(t.hidden && { hidden: true }),
      ...(t.locked && { locked: true }),
      // El usuario lo ha vetado: ni intentarlo.
      ...(t.aiLock && { protected: true }),
      clips: t.clips.map((c) => ({ ...(detail ? c : brief(c)), ...((t.aiLock || c.aiLock) && { protected: true }) }))
    })),
    markers: project.markers
  }
}

let shot: Promise<Compositor> | null = null

function assertPublic(name: string) {
  if (INTERNAL_COMMANDS.has(name)) throw new Error(`El comando "${name}" es interno`)
}

/** La IA no reemplaza archivos existentes sin pedirlo expresamente. */
async function assertFree(path: string, overwrite?: boolean) {
  if (!overwrite && (await bridge.fileExists(path))) {
    throw new Error(`Ya existe "${path}". Usa otra ruta o, si el usuario quiere reemplazarlo, overwrite: true`)
  }
}

async function handle(method: string, params: any, turn: string): Promise<AgentResponse> {
  const options = { source: 'ai' as const, mergeKey: `ai:${turn}`, label: 'Cambios de la IA' }
  await engine()
  switch (method) {
    case 'state':
      return json(summary(editor.project, Boolean(params.detail)))
    case 'command':
      assertPublic(params.name)
      // Un proyecto nuevo no vacía el que está abierto: va aparte.
      if (params.name === 'project.new') {
        await actions.newProject(params.params?.format, params.params?.name, 'ai')
        return json(summary(editor.project, false))
      }
      return json(editor.execute(params.name as CommandName, params.params, options))
    case 'batch':
      for (const command of params.commands) assertPublic(command.name)
      return json(editor.batch(params.commands, options))
    case 'import': {
      const results = []
      for (const path of params.paths as string[]) {
        const assetId = await importAsset(path, { ai: true })
        const clip = params.addToTimeline ? editor.execute('clip.add', { assetId }, options) : null
        results.push({ assetId, clipId: clip?.['clipId'] })
      }
      return json(results)
    }
    case 'sound': {
      const sound = findSound(params.id)
      if (!sound) throw new Error(`No existe el efecto "${params.id}"; búscalo con catalog (type: "sounds")`)
      const assetId = await importAsset(await bridge.soundPath(params.id), { name: sound.name, ai: true })
      const added = editor.execute('clip.add', { assetId, start: params.time }, options)
      if (params.volume !== undefined) editor.execute('clip.update', { clipIds: [added['clipId']], volume: params.volume }, options)
      return json({ clipId: added['clipId'], trackId: added['trackId'], duration: sound.duration })
    }
    case 'cutout': {
      assertAiMayEdit(editor.project, params.clipIds)
      const quality = params.quality ?? (await bridge.cutoutStatus()).recommended
      const changed = await actions.cutout(params.clipIds, quality, options)
      return json({ changed, quality })
    }
    case 'separate': {
      assertAiMayEdit(editor.project, [params.clipId])
      const method = await actions.splitClipAudio(params.clipId, options)
      return json({ method, note: method === 'tracks' ? 'Se usaron las pistas del archivo: "Voces" y "Juego"' : 'Separado con IA: "Voz" y "Fondo"' })
    }
    case 'view': {
      const duration = projectDuration(editor.project)
      const last = Math.max(0, duration - 1 / editor.project.settings.fps)
      let times: number[]
      if (params.times?.length) times = params.times
      else if (params.count) times = Array.from({ length: params.count }, (_, i) => (last * (i + 0.5)) / params.count)
      else times = [params.time ?? currentTime()]
      shot ??= Compositor.create(pool)
      const width = params.width ?? (times.length > 1 ? 384 : 960)
      const image = await renderSheet(editor.project, await shot, times.map((t) => Math.min(t, last)), width)
      return { text: `Capturas en: ${times.map((t) => `${round(t)}s`).join(', ')}`, images: [image] }
    }
    case 'silences': {
      const { ranges } = await actions.removeSilences(params.clipId, params)
      if (!params.previewOnly && ranges.length) {
        editor.execute('timeline.removeRanges', { ranges, ripple: true }, options)
      }
      return json({
        applied: !params.previewOnly && ranges.length > 0,
        count: ranges.length,
        removedSeconds: round(ranges.reduce((s, r) => s + r.end - r.start, 0)),
        ranges: ranges.map((r) => ({ start: round(r.start), end: round(r.end) })),
        ...(findClip(editor.project, params.clipId) ? {} : { note: 'El clip original quedó dividido; usa get_state' })
      })
    }
    case 'transcribe': {
      const segments = await actions.transcribeTimeline(params)
      if (params.addSubtitles && segments.length) editor.execute('subtitles.add', { segments }, options)
      return json({
        segments: segments.map((s) => ({ start: round(s.start), end: round(s.end), text: s.text })),
        subtitlesAdded: Boolean(params.addSubtitles && segments.length)
      })
    }
    case 'translate': {
      const translated = await actions.translateSubtitles(params.from, params.to, options)
      return json({ translated })
    }
    case 'scenes': {
      const times = await actions.detectScenes(params.clipId, params.threshold)
      if (params.split && times.length) splitAt(params.clipId, times, 'ai', options.mergeKey)
      return json({ times: times.map(round), split: Boolean(params.split && times.length) })
    }
    case 'export':
      await assertFree(params.path, params.overwrite)
      return json(await actions.export(params))
    case 'save': {
      const path = params.path ?? useUi.getState().projectPath
      if (!path) throw new Error('Indica "path": el proyecto aún no se ha guardado')
      if (path !== useUi.getState().projectPath) await assertFree(path, params.overwrite)
      await actions.save(path)
      return json({ path })
    }
    case 'open':
      await actions.open(params.path, 'ai')
      return json(summary(editor.project, false))
    case 'seek':
      seek(params.time)
      return json({ cursor: round(currentTime()) })
    case 'undo':
      return json({ done: editor.undo('ai') })
    case 'redo':
      return json({ done: editor.redo('ai') })
    default:
      throw new Error(`Petición desconocida: ${method}`)
  }
}

const READ_ONLY = new Set(['state', 'view', 'transcribe', 'scenes'])

export function startAgent() {
  bridge.onAgentRequest((...args) => {
    // Si la IA va a cambiar algo estando en el menú, se muestra el editor para verlo. Leer no mueve la pantalla.
    if (useUi.getState().screen === 'home' && !READ_ONLY.has(args[0])) setUi({ screen: 'editor' })
    return handle(...args)
  })
}
