/** Servidor MCP local: la puerta por la que cualquier IA maneja el editor. */
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { app } from 'electron'
import { z } from 'zod'
import { ENTRANCES, LOOPS } from '../core/catalog/animations.ts'
import { EFFECT_CATALOG } from '../core/catalog/effects.ts'
import { FILTER_CATALOG } from '../core/catalog/filters.ts'
import { SOUND_CATALOG } from '../core/catalog/sounds.ts'
import { FONTS, TEXT_PRESETS } from '../core/catalog/text.ts'
import { TRANSITION_CATALOG } from '../core/catalog/transitions.ts'
import { COMMANDS, INTERNAL_COMMANDS as HIDDEN } from '../core/commands.ts'
import { TRANSLATE_FROM, TRANSLATE_TO } from '../core/translation.ts'
import type { AgentResponse } from '../shared/ipc.ts'

export type AgentCall = (method: string, params: unknown) => Promise<AgentResponse>

const PORT = Number(process.env['HEXCUT_PORT'] ?? 47800)

export const toolName = (command: string) => command.replace('.', '_')

export const INSTRUCTIONS = `Controlas Hexcut, un editor de video. Los tiempos van en segundos.
- Empieza con get_state para ver pistas, clips, recursos y la posición del cursor.
- Usa view para VER el resultado antes y después de editar; no des por hecho cómo se ve.
- La primera pista de la lista es la capa del fondo; las siguientes se dibujan encima.
- Para varios cambios seguidos usa batch: es atómico y se deshace de una vez.
- Para saber qué se dice usa transcribe.
- Para quitar silencios usa remove_silences. Para quitar fragmentos, timeline_removeRanges.
- Hay cientos de transiciones, filtros, efectos y estilos de texto: búscalos con catalog antes de usarlos.
- Hay efectos de sonido (whoosh, golpes, pops…): búscalos con catalog type "sounds" y ponlos con sound_add.
- Para dividir voces de música, ruido o sonido del juego usa separate_audio.
- Para quitar el fondo de una imagen usa remove_background; para un video con fondo verde, chroma.
- Lo que aparezca con protected: true lo ha vetado el usuario: no puedes cambiarlo, moverlo ni borrarlo. Trabaja sin tocarlo y dile si eso impide lo que pidió.
- Los comandos devuelven los ids afectados. Si algo falla, el mensaje explica cómo corregirlo.`

const CATALOGS = {
  transitions: () => TRANSITION_CATALOG,
  filters: () => FILTER_CATALOG.map(({ id, name, category }) => ({ id, name, category })),
  effects: () => EFFECT_CATALOG.map(({ id, name, category }) => ({ id, name, category })),
  animations: () => [
    ...ENTRANCES.map((a) => ({ ...a, category: a.textOnly ? 'in/out, solo texto' : 'in/out' })),
    ...LOOPS.map((a) => ({ ...a, category: 'loop' }))
  ],
  textStyles: () => TEXT_PRESETS.map(({ sample: _, ...preset }) => preset),
  fonts: () => FONTS.map(({ family }) => ({ id: family, name: family, category: 'fuente' })),
  sounds: () => SOUND_CATALOG.map(({ source: _, ...sound }) => sound)
}
const LIMIT = 60

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Los catálogos son grandes: sin búsqueda se resumen por categorías. */
export function searchCatalog(type: keyof typeof CATALOGS, query?: string, offset = 0) {
  const all = CATALOGS[type]() as { id: string; name: string; category: string }[]
  const words = plain(query ?? '').split(/\s+/).filter(Boolean)
  const found = all.filter((item) => {
    const text = plain(`${item.id} ${item.name} ${item.category}`)
    return words.every((word) => text.includes(word))
  })
  const categories: Record<string, number> = {}
  for (const item of all) categories[item.category] = (categories[item.category] ?? 0) + 1
  return { total: found.length, ...(!words.length && { categories }), offset, items: found.slice(offset, offset + LIMIT) }
}

function buildServer(call: AgentCall): McpServer {
  const server = new McpServer({ name: 'hexcut', version: app.getVersion() }, { instructions: INSTRUCTIONS })

  const tool = (name: string, description: string, inputSchema: z.ZodRawShape, method: string, map = (a: any) => a) => {
    server.registerTool(name, { description, inputSchema }, async (args: unknown) => {
      try {
        const reply = await call(method, map(args))
        return {
          content: [
            ...(reply.text ? [{ type: 'text' as const, text: reply.text }] : []),
            ...(reply.images ?? []).map((data) => ({ type: 'image' as const, data, mimeType: 'image/jpeg' }))
          ]
        }
      } catch (error) {
        return { isError: true, content: [{ type: 'text' as const, text: (error as Error).message }] }
      }
    })
  }

  tool('get_state', 'Resumen del proyecto: ajustes, recursos, pistas, clips, marcadores y cursor.', {
    detail: z.boolean().optional().describe('true = todas las propiedades de cada clip')
  }, 'state')

  server.registerTool(
    'catalog',
    {
      description:
        'Busca transiciones, filtros, efectos visuales, animaciones, estilos de texto, fuentes o efectos de sonido. Devuelve los ids que aceptan los demás comandos. Los estilos de texto traen "style", "y" y "animation" para pasarlos a clip_addText.',
      inputSchema: {
        type: z.enum(Object.keys(CATALOGS) as [keyof typeof CATALOGS, ...(keyof typeof CATALOGS)[]]),
        query: z.string().optional().describe('Palabras del nombre o la categoría, p. ej. "glitch" o "cine"'),
        offset: z.number().int().min(0).optional()
      }
    },
    async ({ type, query, offset }: { type: keyof typeof CATALOGS; query?: string; offset?: number }) => ({
      content: [{ type: 'text' as const, text: JSON.stringify(searchCatalog(type, query, offset)) }]
    })
  )

  for (const [name, command] of Object.entries(COMMANDS)) {
    if (HIDDEN.has(name)) continue
    tool(toolName(name), command.description, command.params.shape, 'command', (params) => ({ name, params }))
  }

  tool('batch', 'Ejecuta varios comandos como un solo paso. Si uno falla no se aplica ninguno.', {
    commands: z.array(z.object({
      name: z.enum(Object.keys(COMMANDS).filter((n) => !HIDDEN.has(n)) as [string, ...string[]]),
      params: z.record(z.string(), z.unknown()).default({})
    })).min(1)
  }, 'batch')

  tool('media_import', 'Importa archivos del disco a la biblioteca y, si se pide, a la línea de tiempo.', {
    paths: z.array(z.string()).min(1).describe('Rutas absolutas'),
    addToTimeline: z.boolean().optional()
  }, 'import')

  tool('view', 'Muestra cómo se ve el video. Con "time" da un fotograma; con "times" o "count" una hoja con varios.', {
    time: z.number().min(0).optional(),
    times: z.array(z.number().min(0)).max(24).optional(),
    count: z.number().int().min(2).max(24).optional().describe('Reparte N capturas por todo el video'),
    width: z.number().int().min(160).max(1920).optional()
  }, 'view')

  tool('remove_silences', 'Detecta silencios de un clip con audio y, salvo previewOnly, los elimina.', {
    clipId: z.string(),
    thresholdDb: z.number().min(-90).max(-5).optional().describe('Por defecto -35'),
    minDuration: z.number().min(0.1).max(10).optional().describe('Por defecto 0.5 s'),
    padding: z.number().min(0).max(1).optional().describe('Margen que se conserva a cada lado, por defecto 0.1 s'),
    previewOnly: z.boolean().optional()
  }, 'silences')

  tool('transcribe', 'Escucha el audio: devuelve las frases dichas con sus tiempos en la línea de tiempo (local, con whisper). Con addSubtitles=true además crea los subtítulos.', {
    clipId: z.string().optional().describe('Por defecto, todos los clips con audio'),
    language: z.string().optional().describe('"auto" (por defecto), "es", "en"…'),
    includeGame: z.boolean().optional().describe('Subtitular también las voces del juego, si la grabación trae pistas aparte'),
    addSubtitles: z.boolean().optional()
  }, 'transcribe')

  tool('translate_subtitles', 'Traduce los subtítulos de la línea de tiempo en el equipo (sin gastar cuota). Primero deben existir.', {
    from: z.enum(TRANSLATE_FROM).describe('Idioma en que están'),
    to: z.enum(TRANSLATE_TO)
  }, 'translate')

  tool('detect_scenes', 'Busca cambios de escena en un clip de video y, con split=true, lo corta en ellos.', {
    clipId: z.string(),
    threshold: z.number().min(0.05).max(0.95).optional().describe('Menor = más sensible. Por defecto 0.35'),
    split: z.boolean().optional()
  }, 'scenes')

  tool('sound_add', 'Pone un efecto de sonido incluido en una pista de audio libre.', {
    id: z.string().describe('Id del catálogo "sounds", p. ej. "whoosh-01"'),
    time: z.number().min(0).describe('Segundo de la línea de tiempo donde empieza'),
    volume: z.number().min(0).max(4).optional().describe('1 = original')
  }, 'sound')

  tool('remove_background', 'Deja transparente el fondo de clips de imagen (en el equipo, sin internet salvo la primera descarga del modelo).', {
    clipIds: z.array(z.string()).min(1),
    quality: z.enum(['fast', 'best']).optional().describe('best recorta mejor y usa más memoria')
  }, 'cutout')

  tool('separate_audio', 'Divide el audio de un clip en dos pistas (voces y resto: música, ruido o juego) y silencia el original.', {
    clipId: z.string()
  }, 'separate')

  tool('export_video', 'Exporta el video o solo el audio. El formato sale de la extensión de path. Tarda según la duración.', {
    path: z.string().describe('Ruta absoluta terminada en .mp4, .mov, .webm o .gif (video), o .mp3, .m4a o .wav (solo audio)'),
    resolution: z.number().int().min(240).max(2160).optional().describe('Lado corto en píxeles'),
    fps: z.number().int().min(1).max(60).optional().describe('Por defecto, los del proyecto'),
    quality: z.enum(['alta', 'media', 'ligera']).optional(),
    overwrite: z.boolean().optional().describe('Necesario para reemplazar un archivo que ya existe')
  }, 'export')

  tool('project_save', 'Guarda el proyecto (.hexcut).', { path: z.string().optional(), overwrite: z.boolean().optional() }, 'save')
  tool('project_open', 'Abre un proyecto .hexcut.', { path: z.string() }, 'open')
  tool('seek', 'Mueve el cursor de la vista previa para enseñar algo al usuario.', { time: z.number().min(0) }, 'seek')
  tool('undo', 'Deshace el último paso.', {}, 'undo')
  tool('redo', 'Rehace el último paso deshecho.', {}, 'redo')
  return server
}

export interface McpInfo {
  url: string
  token: string
}

function loadToken(file: string): string {
  try {
    const token = (JSON.parse(readFileSync(file, 'utf8')) as McpInfo).token
    if (token) return token
  } catch {
    /* primera ejecución */
  }
  return randomBytes(24).toString('hex')
}

export async function startMcp(call: AgentCall): Promise<McpInfo> {
  const dir = app.getPath('userData')
  const file = join(dir, 'mcp.json')
  const token = loadToken(file)

  const http = createServer(async (req, res) => {
    const origin = req.headers.origin
    if (origin || req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401).end('No autorizado')
      return
    }
    if (req.method !== 'POST' || req.url !== '/mcp') {
      res.writeHead(405).end()
      return
    }
    const server = buildServer(call)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => void server.close())
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res)
    } catch (error) {
      console.error('Error MCP', error)
      if (!res.headersSent) res.writeHead(500).end()
    }
  })

  const port = await new Promise<number>((resolve, reject) => {
    http.once('error', (error: NodeJS.ErrnoException) => {
      // Puerto ocupado: se usa uno libre; mcp.json dice cuál.
      if (error.code !== 'EADDRINUSE') return reject(error)
      http.listen(0, '127.0.0.1', () => resolve((http.address() as { port: number }).port))
    })
    http.listen(PORT, '127.0.0.1', () => resolve((http.address() as { port: number }).port))
  })

  const info = { url: `http://127.0.0.1:${port}/mcp`, token }
  // Contiene el token: solo lo puede leer el propio usuario.
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await chmod(file, 0o600).catch(() => {})
  await writeFile(file, JSON.stringify(info, null, 2), { mode: 0o600 })
  return info
}
