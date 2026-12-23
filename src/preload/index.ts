import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AgentResponse, ChatEvent, HexcutBridge } from '../shared/ipc.ts'

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>

const bridge: HexcutBridge = {
  pickMedia: () => invoke('media:pick'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  probe: (path) => invoke('media:probe', path),
  allowPaths: (paths) => invoke('media:allow', paths),
  mediaUrl: (path) => `hexcut-media://file/${encodeURIComponent(path)}`,
  makeCompatible: (path) => invoke('media:compatible', path),
  detectSilences: (path, options) => invoke('media:silences', path, options),

  audioPeaks: (path) => invoke('media:peaks', path),
  projectsList: () => invoke('projects:list'),
  projectsCreate: (json) => invoke('projects:create', json),
  projectsLoad: (id) => invoke('projects:load', id),
  projectsSave: (id, json, thumbnail) => invoke('projects:save', id, json, thumbnail),
  projectsSaveChat: (id, json) => invoke('projects:chat', id, json),
  projectsRename: (id, name) => invoke('projects:rename', id, name),
  projectsDuplicate: (id) => invoke('projects:duplicate', id),
  projectsTrash: (id) => invoke('projects:trash', id),
  detectScenes: (path, threshold) => invoke('media:scenes', path, threshold),
  systemInfo: () => invoke('system:info'),
  translatorStatus: (from, to) => invoke('translate:status', from, to),
  installTranslator: (from, to) => invoke('translate:install', from, to),
  translate: (texts, from, to) => invoke('translate:run', texts, from, to),
  transcriberStatus: (quality) => invoke('whisper:status', quality),
  installTranscriber: (quality) => invoke('whisper:install', quality),
  transcribe: (path, language, includeGame, quality) => invoke('whisper:transcribe', path, language, includeGame, quality),
  cutoutStatus: () => invoke('cutout:status'),
  splitAudio: (path) => invoke('audio:split', path),
  removeBackground: (path, quality) => invoke('cutout:run', path, quality),
  webInfo: (url) => invoke('web:info', url),
  webDownload: (url, format) => invoke('web:download', url, format),
  webCancel: () => invoke('web:cancel'),
  onWebProgress(listener) {
    const handler = (_: unknown, fraction: number, step: string) => listener(fraction, step)
    ipcRenderer.on('web:progress', handler)
    return () => ipcRenderer.removeListener('web:progress', handler)
  },
  onTaskProgress(listener) {
    const handler = (_: unknown, fraction: number) => listener(fraction)
    ipcRenderer.on('task:progress', handler)
    return () => ipcRenderer.off('task:progress', handler)
  },

  saveDialog: (name, extension) => invoke('dialog:save', name, extension),
  openProjectDialog: () => invoke('dialog:openProject'),
  writeProject: (path, json) => invoke('project:write', path, json),
  readProject: (path) => invoke('project:read', path),

  fileExists: (path) => invoke('file:exists', path),
  fileOpen: (path) => invoke('file:open', path),
  fileWrite: (handle, data, position) => invoke('file:write', handle, data, position),
  fileClose: (handle, keep, audioKbps) => invoke('file:close', handle, keep, audioKbps),
  showInFolder: (path) => invoke('file:show', path),

  onAgentRequest(handler) {
    const listener = async (_: unknown, id: number, method: string, params: unknown, turn: string) => {
      let reply: { ok: true; value: AgentResponse } | { ok: false; error: string }
      try {
        reply = { ok: true, value: await handler(method, params, turn) }
      } catch (error) {
        reply = { ok: false, error: (error as Error).message }
      }
      ipcRenderer.send('agent:reply', id, reply)
    }
    ipcRenderer.on('agent:request', listener)
    ipcRenderer.send('agent:ready')
    return () => ipcRenderer.off('agent:request', listener)
  },

  chatSend: (provider, message, context, choice) => invoke('chat:send', provider, message, context, choice),
  aiAccounts: () => invoke('ai:accounts'),
  aiSetup: (provider, step) => invoke('ai:setup', provider, step),
  aiConnect: (provider) => invoke('ai:connect', provider),
  aiDisconnect: (provider) => invoke('ai:disconnect', provider),
  toolsStatus: () => invoke('tools:status'),
  installFfmpeg: () => invoke('tools:ffmpeg'),
  chatModels: () => invoke('chat:models'),
  soundPath: (id) => invoke('sound:path', id),
  chatStop: () => invoke('chat:stop'),
  chatReset: () => invoke('chat:reset'),
  onChatEvent(listener) {
    const handler = (_: unknown, event: ChatEvent) => listener(event)
    ipcRenderer.on('chat:event', handler)
    return () => ipcRenderer.off('chat:event', handler)
  }
}

contextBridge.exposeInMainWorld('hexcut', bridge)
