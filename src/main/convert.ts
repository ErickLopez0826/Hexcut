/** Formatos que el navegador no sabe escribir: se convierten con FFmpeg desde un intermedio propio. */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { AUDIO_KBPS } from '../shared/exportFormats.ts'
import { FFMPEG, LOCAL_ONLY } from './media.ts'

const run = promisify(execFile)

export async function convertExport(source: string, target: string, extension: '.mp3' | '.gif', audioKbps?: number) {
  const kbps = AUDIO_KBPS.find((v) => v === audioKbps) ?? 192
  const output =
    extension === '.mp3'
      ? ['-vn', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, '-f', 'mp3']
      : [
          // La paleta se calcula del propio video: con la fija los degradados salen a bandas.
          '-filter_complex', 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
          '-loop', '0', '-f', 'gif'
        ]
  await run(FFMPEG, ['-v', 'error', '-y', ...LOCAL_ONLY, '-i', source, ...output, target], {
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024
  })
}
