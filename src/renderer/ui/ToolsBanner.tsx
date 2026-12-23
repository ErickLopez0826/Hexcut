/** Aviso para equipos sin FFmpeg: lo descarga con un botón. */
import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bridge } from '../app.ts'

export function ToolsBanner() {
  const [missing, setMissing] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void bridge.toolsStatus().then((status) => setMissing(!status.ffmpeg))
  }, [])

  if (!missing) return null

  const install = async () => {
    setError(null)
    setProgress(0)
    const off = bridge.onTaskProgress(setProgress)
    try {
      await bridge.installFfmpeg()
      setMissing(false)
    } catch (e) {
      setError((e as Error).message.replace(/^.*?Error: /, ''))
    } finally {
      off()
      setProgress(null)
    }
  }

  return (
    <div className="tools-banner chamfer rise" role="alert">
      <span>{error ?? 'Falta FFmpeg: Hexcut lo necesita para importar y exportar.'}</span>
      <button className="btn primary" disabled={progress !== null} onClick={() => void install()}>
        <Download size={14} />
        {progress === null ? 'Descargar (120 MB)' : `Descargando… ${Math.round(progress * 100)} %`}
      </button>
    </div>
  )
}
