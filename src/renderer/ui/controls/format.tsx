import { FORMATS, type FormatId } from '../../../core/model.ts'
import type { SelectOption } from './Select.tsx'

/** Proportional rectangle icon reflecting the exact aspect ratio of a video format. */
function FormatIcon({ width, height }: { width: number; height: number }) {
  const scale = Math.min(14 / width, 14 / height, Math.sqrt(115 / (width * height)))
  const w = Math.max(4, Math.round(width * scale))
  const h = Math.max(4, Math.round(height * scale))
  return (
    <span className="hc-format-icon" aria-hidden="true">
      <span className="hc-format-rect" style={{ width: w, height: h }} />
    </span>
  )
}

export const FORMAT_SELECT_OPTIONS: SelectOption[] = (
  Object.entries(FORMATS) as [FormatId, (typeof FORMATS)[FormatId]][]
).map(([id, format]) => ({
  value: id,
  label: format.label,
  hint: `${format.width}×${format.height}`,
  icon: <FormatIcon width={format.width} height={format.height} />
}))
