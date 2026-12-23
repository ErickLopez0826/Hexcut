/** Menú contextual único de la app: se abre con `openMenu` desde cualquier parte. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import './menu.css'

export type MenuItem =
  | { label: string; icon?: ReactNode; keys?: string; danger?: boolean; disabled?: boolean; run(): void }
  | 'separator'

interface MenuState {
  menu: { x: number; y: number; items: MenuItem[] } | null
}

const useMenu = create<MenuState>(() => ({ menu: null }))

export function openMenu(event: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }, items: MenuItem[]) {
  event.preventDefault()
  event.stopPropagation()
  useMenu.setState({ menu: { x: event.clientX, y: event.clientY, items } })
}

const close = () => useMenu.setState({ menu: null })

export function ContextMenu() {
  const menu = useMenu((s) => s.menu)
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: 0, top: 0 })

  // Si no cabe hacia abajo o a la derecha, se abre hacia el otro lado.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return
    const { offsetWidth: w, offsetHeight: h } = ref.current
    setPosition({
      left: Math.max(4, Math.min(menu.x, window.innerWidth - w - 4)),
      top: Math.max(4, menu.y + h > window.innerHeight - 4 ? menu.y - h : menu.y)
    })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const outside = (e: Event) => !ref.current?.contains(e.target as Node) && close()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('wheel', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', key)
    }
  }, [menu])

  if (!menu) return null
  return (
    <div ref={ref} className="context-menu chamfer rise" role="menu" style={position}>
      {menu.items.map((item, i) =>
        item === 'separator' ? (
          <hr key={i} />
        ) : (
          <button
            key={item.label}
            role="menuitem"
            className={item.danger ? 'danger' : ''}
            disabled={item.disabled}
            onClick={() => {
              close()
              item.run()
            }}
          >
            <span className="context-menu-icon">{item.icon}</span>
            <span>{item.label}</span>
            {item.keys && <kbd>{item.keys}</kbd>}
          </button>
        )
      )}
    </div>
  )
}
