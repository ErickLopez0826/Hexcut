/** Las dos señales sobre la IA: qué editó ella y qué no puede tocar. */
import { ShieldCheck, Sparkles } from 'lucide-react'
import './aimark.css'

export function aiSummary(aspects: string[]): string {
  const changes = aspects.filter((a) => a !== 'creado')
  if (!aspects.includes('creado')) return `Editado por la IA: ${changes.join(', ')}`
  return changes.length ? `Creado por la IA, que además cambió: ${changes.join(', ')}` : 'Creado por la IA'
}

/** Sin cambios de la IA no hay icono: lo hecho a mano se ve como siempre. */
export function AiBadge({ aspects }: { aspects: string[] | undefined }) {
  if (!aspects?.length) return null
  const title = aiSummary(aspects)
  return (
    <span className="ai-mark hexagon" title={title} aria-label={title} role="img">
      <Sparkles size={9} />
    </span>
  )
}

export function ShieldMark({ title = 'Protegido: la IA no puede cambiarlo' }: { title?: string }) {
  return (
    <span className="ai-shield" title={title} aria-label={title} role="img">
      <ShieldCheck size={12} />
    </span>
  )
}
