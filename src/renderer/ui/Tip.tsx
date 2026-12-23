import type { ReactNode } from 'react'

/** Tooltip shown on hover: optional visual demo, title, shortcut, and description. */
export function Tip({ title, text, keys, below, demo, children }: {
  title: string
  text?: string
  keys?: string
  below?: boolean
  demo?: ReactNode
  children: ReactNode
}) {
  return (
    <span className={below ? 'tip below' : 'tip'}>
      {children}
      <span className="tip-box" role="tooltip">
        {demo && <span className="tip-demo">{demo}</span>}
        <span className="tip-title">{title}{keys && <kbd>{keys}</kbd>}</span>
        {text && <><br /><span className="tip-text">{text}</span></>}
      </span>
    </span>
  )
}
