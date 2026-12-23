import { access, open, readFile, rename, rm, writeFile, type FileHandle } from 'node:fs/promises'
import { extname, isAbsolute, join, resolve } from 'node:path'
import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron'
import { isLocalPath } from '../core/model.ts'
import type { AgentResponse, AiProvider, CutoutQuality, WebFormat, ModelChoice } from '../shared/ipc.ts'
import type { SubtitleChoice } from '../shared/requirements.ts'
import { accounts, connect, disconnect, setup } from './accounts.ts'
import { ChatManager, forgetModels, listModels } from './chat.ts'
import { convertExport } from './convert.ts'
import { EXPORT_FORMATS, EXPORT_FORMAT_IDS, type ExportFormat } from '../shared/exportFormats.ts'
import { cutoutStatus, removeBackground } from './cutout.ts'
import { MEDIA_EXTENSIONS, allow, audioPeaks, detectScenes, detectSilences, handleMediaProtocol, hasFfmpeg, isImportedFile, makeCompatible, probe, registerMediaScheme } from './media.ts'
import { startMcp, type McpInfo } from './mcp.ts'
import { soundPath } from './sounds.ts'
import { splitAudio } from './split.ts'
import { cancelWeb, webDownload, webInfo } from './webmedia.ts'
import { installFfmpeg, pickFfmpeg } from './tools.ts'
import { createStored, duplicateStored, listStored, loadStored, renameStored, saveChat, saveStored, trashStored } from './projects.ts'
import { systemInfo } from './system.ts'
import { install, status, transcribe } from './transcribe.ts'
import { installTranslator, translate, translatorStatus } from './translate.ts'

registerMediaScheme()
app.setName('Hexcut')
if (process.env['HEXCUT_USER_DATA']) app.setPath('userData', process.env['HEXCUT_USER_DATA'])

let window: BrowserWindow | null = null

// ---------- peticiones de la IA hacia la interfaz ----------

let requestId = 0
let turn = 1
let lastCall = 0
const pending = new Map<number, { resolve(v: AgentResponse): void; reject(e: Error): void }>()
let rendererReady: () => void
let ready = new Promise<void>((resolve) => (rendererReady = resolve))

async function callRenderer(method: string, params: unknown): Promise<AgentResponse> {
  // Las peticiones seguidas se agrupan en un mismo paso de deshacer.
  if (Date.now() - lastCall > 60_000) turn++
  lastCall = Date.now()
  await ready
  if (!window) throw new Error('La ventana de Hexcut está cerrada')
  const id = ++requestId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    window!.webContents.send('agent:request', id, method, params, String(turn))
  })
}

ipcMain.on('agent:ready', () => rendererReady())
ipcMain.on('agent:reply', (_, id: number, reply: { ok: boolean; value?: AgentResponse; error?: string }) => {
  const request = pending.get(id)
  pending.delete(id)
  lastCall = Date.now()
  if (reply.ok) request?.resolve(reply.value!)
  else request?.reject(new Error(reply.error))
})

// ---------- archivos ----------

const handles = new Map<number, { file: FileHandle; path: string; temp: string }>()
let handleId = 0

/** Proyectos y exportaciones solo en discos locales: una ruta de red filtraría credenciales de Windows. */
function localFile(path: string, ...extensions: string[]): string {
  if (!isLocalPath(path) || !isAbsolute(path) || !extensions.some((e) => path.toLowerCase().endsWith(e))) {
    throw new Error(`Indica una ruta local absoluta terminada en ${extensions.join(', ')}`)
  }
  return resolve(path)
}

const EXPORT_EXTENSIONS = EXPORT_FORMAT_IDS.map((id) => `.${id}`)

function registerIpc() {
  ipcMain.handle('media:pick', async () => {
    const result = await dialog.showOpenDialog(window!, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Video, audio e imágenes', extensions: MEDIA_EXTENSIONS }]
    })
    return result.filePaths
  })
  ipcMain.handle('media:probe', (_, path: string) => probe(path))
  ipcMain.handle('sound:path', (_, id: string) => soundPath(id))
  ipcMain.handle('media:allow', async (_, paths: string[]) => {
    const results = await Promise.allSettled(paths.map(allow))
    return paths.filter((_, i) => results[i]!.status === 'rejected')
  })
  ipcMain.handle('media:compatible', (_, path: string) => makeCompatible(path))
  ipcMain.handle('media:silences', (_, path: string, options) => detectSilences(path, options))

  ipcMain.handle('media:peaks', (_, path: string) => audioPeaks(path))
  ipcMain.handle('projects:list', () => listStored())
  ipcMain.handle('projects:create', (_, json: string) => createStored(json))
  ipcMain.handle('projects:load', (_, id: string) => loadStored(id))
  ipcMain.handle('projects:save', (_, id: string, json: string, thumbnail?: string) => saveStored(id, json, thumbnail))
  ipcMain.handle('projects:chat', (_, id: string, json: string) => saveChat(id, json))
  ipcMain.handle('projects:rename', (_, id: string, name: string) => renameStored(id, name))
  ipcMain.handle('projects:duplicate', (_, id: string) => duplicateStored(id))
  ipcMain.handle('projects:trash', (_, id: string) => trashStored(id))
  ipcMain.handle('media:scenes', (_, path: string, threshold?: number) => detectScenes(path, threshold))
  const progress = (fraction: number) => window?.webContents.send('task:progress', fraction)
  ipcMain.handle('cutout:status', () => cutoutStatus())
  ipcMain.handle('cutout:run', (_, path: string, quality: CutoutQuality) => removeBackground(path, quality, progress))
  ipcMain.handle('whisper:status', (_, quality?: SubtitleChoice) => status(quality))
  ipcMain.handle('whisper:install', (_, quality?: SubtitleChoice) => install(quality, progress))
  ipcMain.handle('whisper:transcribe', (_, path: string, language?: string, includeGame?: boolean, quality?: SubtitleChoice) =>
    transcribe(path, language, progress, includeGame, quality)
  )
  ipcMain.handle('system:info', () => systemInfo())
  ipcMain.handle('translate:status', (_, from: string, to: string) => translatorStatus(from, to))
  ipcMain.handle('translate:install', (_, from: string, to: string) => installTranslator(from, to, progress))
  ipcMain.handle('translate:run', (_, texts: string[], from: string, to: string) => translate(texts, from, to, progress))
  ipcMain.handle('audio:split', (_, path: string) => splitAudio(path, progress))
  ipcMain.handle('tools:status', async () => ({ ffmpeg: await hasFfmpeg() }))
  ipcMain.handle('tools:ffmpeg', () => installFfmpeg(progress))
  const webProgress = (fraction: number, step: string) => window?.webContents.send('web:progress', fraction, step)
  ipcMain.handle('web:info', (_, url: string) => webInfo(url, webProgress))
  ipcMain.handle('web:download', (_, url: string, format: WebFormat) => webDownload(url, format, webProgress))
  ipcMain.handle('web:cancel', () => cancelWeb())
  app.on('before-quit', () => cancelWeb())

  ipcMain.handle('dialog:save', async (_, name: string, extension: string) => {
    const format = EXPORT_FORMATS[extension as ExportFormat]
    const result = await dialog.showSaveDialog(window!, {
      defaultPath: join(app.getPath(!format ? 'documents' : format.kind === 'audio' ? 'music' : 'videos'), `${name}.${extension}`),
      filters: [{ name: format ? `${format.kind === 'audio' ? 'Audio' : 'Video'} ${format.label}` : 'Proyecto Hexcut', extensions: [extension] }]
    })
    return result.canceled ? null : result.filePath
  })
  ipcMain.handle('dialog:openProject', async () => {
    const result = await dialog.showOpenDialog(window!, {
      properties: ['openFile'],
      filters: [{ name: 'Proyecto Hexcut', extensions: ['hexcut'] }]
    })
    return result.filePaths[0] ?? null
  })
  ipcMain.handle('project:write', async (_, target: string, json: string) => {
    const path = localFile(target, '.hexcut')
    await writeFile(`${path}.tmp`, json, 'utf8')
    await rename(`${path}.tmp`, path)
  })
  ipcMain.handle('project:read', (_, path: string) => readFile(localFile(path, '.hexcut'), 'utf8'))

  ipcMain.handle('file:exists', (_, path: string) =>
    isLocalPath(path) && isAbsolute(path) ? access(path).then(() => true, () => false) : false
  )

  // Se escribe en un archivo temporal para no destruir uno anterior si la exportación falla.
  ipcMain.handle('file:open', async (_, target: string) => {
    const path = localFile(target, ...EXPORT_EXTENSIONS)
    if (await isImportedFile(path)) {
      throw new Error('No se puede exportar encima de un archivo original del proyecto. Elige otro nombre.')
    }
    const temp = `${path}.parcial`
    handles.set(++handleId, { file: await open(temp, 'w'), path, temp })
    return handleId
  })
  ipcMain.handle('file:write', async (_, id: number, data: Uint8Array, position: number) => {
    await handles.get(id)!.file.write(data, 0, data.byteLength, position)
  })
  ipcMain.handle('file:close', async (_, id: number, keep: boolean, audioKbps?: number) => {
    const handle = handles.get(id)
    if (!handle) return
    handles.delete(id)
    await handle.file.close()
    if (!keep) return rm(handle.temp, { force: true })
    // El destino pudo importarse mientras se exportaba.
    if (await isImportedFile(handle.path)) {
      await rm(handle.temp, { force: true })
      throw new Error('El destino es ahora un archivo original del proyecto; la exportación se descartó')
    }
    const extension = extname(handle.path).toLowerCase()
    if (extension !== '.mp3' && extension !== '.gif') return rename(handle.temp, handle.path)
    // Lo escrito es un WAV o un MP4 intermedio: FFmpeg hace el archivo final.
    const converted = `${handle.path}.convertido`
    try {
      await convertExport(handle.temp, converted, extension, audioKbps)
      await rename(converted, handle.path)
    } finally {
      await rm(converted, { force: true })
      await rm(handle.temp, { force: true })
    }
  })
  ipcMain.handle('file:show', (_, path: string) => shell.showItemInFolder(path))
}

function createWindow() {
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    title: 'Hexcut',
    backgroundColor: '#0e1014',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0e1014', symbolColor: '#c9ced8', height: 47 },
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      // La IA puede exportar o capturar con la ventana en segundo plano.
      backgroundThrottling: false
    }
  })
  window.once('ready-to-show', () => window?.show())
  window.on('closed', () => (window = null))
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('did-start-loading', () => {
    ready = new Promise<void>((resolve) => (rendererReady = resolve))
  })
  const url = process.env['ELECTRON_RENDERER_URL']
  if (url) void window.loadURL(url)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  void app.whenReady().then(async () => {
    await pickFfmpeg()
    handleMediaProtocol()
    registerIpc()
    let mcp: McpInfo
    const chat = new ChatManager(
      () => mcp,
      join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'mcp', 'stdio.mjs'),
      (event) => window?.webContents.send('chat:event', event)
    )
    ipcMain.handle('chat:send', (_, provider: AiProvider, message: string, context?: string, choice?: ModelChoice) => {
      turn++
      lastCall = Date.now()
      return chat.send(provider, message, context, choice)
    })
    ipcMain.handle('chat:models', () => listModels())
    ipcMain.handle('ai:accounts', () => accounts())
    ipcMain.handle('ai:setup', (_, provider: AiProvider, step: 'install' | 'login') => setup(provider, step))
    ipcMain.handle('ai:connect', (_, provider: AiProvider) => {
      forgetModels()
      return connect(provider)
    })
    ipcMain.handle('ai:disconnect', (_, provider: AiProvider) => disconnect(provider))
    ipcMain.handle('chat:stop', () => chat.stop())
    ipcMain.handle('chat:reset', () => chat.reset())
    app.on('before-quit', () => chat.stop())
    mcp = await startMcp(callRenderer)
    createWindow()
    app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
  })
  app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit())
}
