/** Efectos de sonido incluidos con la aplicación. */
import { copyFile, mkdir, rename, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { findSound } from '../core/catalog/sounds.ts'
import { allow } from './media.ts'

const bundled = () => (app.isPackaged ? join(process.resourcesPath, 'sounds') : join(app.getAppPath(), 'resources', 'sounds'))

/**
 * Los proyectos apuntan a una copia en los datos del usuario, no a la carpeta de
 * instalación, que cambia al actualizar.
 */
export async function soundPath(id: string): Promise<string> {
  if (!findSound(id)) throw new Error(`No existe el efecto de sonido "${id}"; consulta la herramienta catalog`)
  const dir = join(app.getPath('userData'), 'sonidos')
  const target = join(dir, `${id}.ogg`)
  if (!(await stat(target).catch(() => null))?.size) {
    await mkdir(dir, { recursive: true })
    await copyFile(join(bundled(), `${id}.ogg`), `${target}.parcial`)
    await rename(`${target}.parcial`, target)
  }
  await allow(target)
  return target
}
