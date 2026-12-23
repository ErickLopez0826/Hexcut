/**
 * Biblioteca de proyectos: cada uno en su carpeta dentro de los datos de la app,
 * con el archivo .hexcut, su resumen, la miniatura y la conversación con la IA.
 */
import { randomUUID } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, shell } from 'electron'
import { projectDuration, type Project } from '../core/model.ts'
import type { ProjectSummary } from '../shared/ipc.ts'

const root = () => join(app.getPath('userData'), 'proyectos')

/** El id forma parte de una ruta: solo se aceptan los generados aquí. */
function folder(id: string) {
  if (!/^p_[0-9a-f]{32}$/.test(id)) throw new Error('Proyecto no válido')
  return join(root(), id)
}

// Las escrituras van en cola y por archivo temporal para no dejar copias a medias.
let queue: Promise<unknown> = Promise.resolve()
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task)
  queue = result.catch(() => {})
  return result
}

async function replace(path: string, data: string | Buffer) {
  await writeFile(`${path}.tmp`, data)
  await rename(`${path}.tmp`, path)
}

const optional = (path: string) => readFile(path, 'utf8').catch(() => null)

async function write(id: string, json: string, thumbnail?: string | null) {
  const dir = folder(id)
  await mkdir(dir, { recursive: true })
  const project = JSON.parse(json) as Project
  await replace(join(dir, 'project.hexcut'), json)
  const meta = {
    name: project.name,
    format: project.settings.format,
    duration: projectDuration(project),
    updatedAt: Date.now()
  }
  await replace(join(dir, 'meta.json'), JSON.stringify(meta))
  if (thumbnail) await replace(join(dir, 'thumb.jpg'), Buffer.from(thumbnail.replace(/^data:[^,]*,/, ''), 'base64'))
}

const newId = () => `p_${randomUUID().replaceAll('-', '')}`

export function createStored(json: string): Promise<string> {
  return enqueue(async () => {
    const id = newId()
    await write(id, json)
    return id
  })
}

export const saveStored = (id: string, json: string, thumbnail?: string | null) => enqueue(() => write(id, json, thumbnail))

export function saveChat(id: string, json: string) {
  return enqueue(async () => {
    const dir = folder(id)
    await mkdir(dir, { recursive: true })
    await replace(join(dir, 'chat.json'), json)
  })
}

export async function loadStored(id: string) {
  await queue
  const dir = folder(id)
  return {
    json: await readFile(join(dir, 'project.hexcut'), 'utf8'),
    chat: await optional(join(dir, 'chat.json'))
  }
}

export async function listStored(): Promise<ProjectSummary[]> {
  await migrateAutosave()
  await queue
  const ids = await readdir(root()).catch(() => [] as string[])
  const list = await Promise.all(
    ids.map(async (id): Promise<ProjectSummary | null> => {
      try {
        const dir = folder(id)
        const meta = JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8'))
        const thumb = await readFile(join(dir, 'thumb.jpg')).catch(() => null)
        return { id, ...meta, thumbnail: thumb ? `data:image/jpeg;base64,${thumb.toString('base64')}` : null }
      } catch {
        return null
      }
    })
  )
  return list.filter((p) => p !== null).sort((a, b) => b.updatedAt - a.updatedAt)
}

export function renameStored(id: string, name: string) {
  return enqueue(async () => {
    const project = JSON.parse(await readFile(join(folder(id), 'project.hexcut'), 'utf8')) as Project
    project.name = name.slice(0, 120)
    await write(id, JSON.stringify(project, null, 2))
  })
}

export function duplicateStored(id: string): Promise<string> {
  return enqueue(async () => {
    const copy = newId()
    await cp(folder(id), folder(copy), { recursive: true })
    const project = JSON.parse(await readFile(join(folder(copy), 'project.hexcut'), 'utf8')) as Project
    project.name = `${project.name} (copia)`
    await write(copy, JSON.stringify(project, null, 2))
    return copy
  })
}

/** A la papelera de Windows, para que se pueda recuperar. */
export const trashStored = (id: string) => enqueue(() => shell.trashItem(folder(id)))

/** La versión anterior guardaba un único trabajo; pasa a ser el primer proyecto. */
let migrating: Promise<void> | null = null
function migrateAutosave() {
  migrating ??= (async () => {
    const old = join(app.getPath('userData'), 'autoguardado.json')
    const content = await optional(old)
    if (!content) return
    try {
      const { project } = JSON.parse(content) as { project: Project }
      if (project.assets.length || project.tracks.some((t) => t.clips.length)) {
        await createStored(JSON.stringify(project, null, 2))
      }
      await rename(old, `${old}.migrado`)
    } catch (error) {
      console.warn('No se pudo migrar el autoguardado', error)
    }
  })()
  return migrating
}
