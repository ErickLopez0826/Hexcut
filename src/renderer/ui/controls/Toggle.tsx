import { useId } from 'react'
import './controls.css'

export interface ToggleProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
  title?: string
  id?: string
  className?: string
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
  title,
  id,
  className
}: ToggleProps) {
  const autoId = useId()
  const switchId = id ?? autoId
  const labelId = `${switchId}-label`

  return (
    <div
      className={`hc-toggle${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}${className ? ` ${className}` : ''}`}
      title={title}
      onClick={(event) => {
        if (disabled) return
        if (event.target instanceof Element && event.target.closest('button')) return
        onChange(!checked)
      }}
    >
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        className="hc-toggle-track chamfer"
        onClick={() => onChange(!checked)}
        onKeyDown={(event) => {
          if (event.key === ' ' || event.key === 'Enter') {
            event.stopPropagation()
          }
        }}
      >
        <span className="hc-toggle-thumb hexagon" aria-hidden="true" />
      </button>
      <span id={labelId} className="hc-toggle-label">
        {label}
      </span>
    </div>
  )
}
