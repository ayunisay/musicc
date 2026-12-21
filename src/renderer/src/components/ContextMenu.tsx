import { ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { closeMenu, menu, type MenuEntry, type MenuItem } from '../menu'
import { useStore } from '../store'

const MARGIN = 4

interface PanelProps {
  entries: MenuEntry[]
  x: number
  y: number
  /** Untuk submenu: tepi kiri menu induk, dipakai bila tidak muat di kanan. */
  flipX?: number
  autoFocus: boolean
  /** Submenu: kembali ke menu induk (←). */
  onBack?: () => void
}

const items = (el: HTMLElement): HTMLButtonElement[] =>
  Array.from(el.querySelectorAll<HTMLButtonElement>(':scope > [role="menuitem"]:not(:disabled)'))

function Panel({ entries, x, y, flipX, autoFocus, onBack }: PanelProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y, ready: false })
  const [sub, setSub] = useState<{ index: number; rect: DOMRect; focus: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current!
    const { width, height } = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let left = x
    if (left + width > vw - MARGIN) left = flipX !== undefined ? flipX - width : vw - width - MARGIN
    const top = y + height > vh - MARGIN ? Math.max(MARGIN, vh - height - MARGIN) : y
    setPos({ left: Math.max(MARGIN, left), top, ready: true })
  }, [x, y, flipX])

  // Fokus baru bisa dipindah setelah menu terlihat (elemen visibility:hidden tidak bisa difokus).
  useLayoutEffect(() => {
    if (pos.ready && autoFocus) items(ref.current!)[0]?.focus()
  }, [pos.ready, autoFocus])

  const openSub = (index: number, target: HTMLElement, focus: boolean): void => {
    setSub({ index, rect: target.getBoundingClientRect(), focus })
  }

  const select = (item: MenuItem, index: number, target: HTMLElement, viaKey: boolean): void => {
    if (item.disabled) return
    if (item.submenu) return openSub(index, target, viaKey)
    closeMenu(viaKey)
    item.onSelect?.()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.target instanceof HTMLElement && e.target.parentElement !== ref.current) return
    const list = items(ref.current!)
    const i = list.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      list[(i + step + list.length) % list.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      list[e.key === 'Home' ? 0 : list.length - 1]?.focus()
    } else if (e.key === 'ArrowRight' && i >= 0) {
      const index = Number(list[i].dataset.index)
      const entry = entries[index]
      if (entry !== 'separator' && entry.submenu) {
        e.preventDefault()
        openSub(index, list[i], true)
      }
    } else if (e.key === 'ArrowLeft' && onBack) {
      e.preventDefault()
      onBack()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      closeMenu(true)
    } else if (e.key === 'Tab') {
      e.preventDefault()
    }
  }

  const subEntry = sub ? entries[sub.index] : null
  return (
    <>
      <div
        ref={ref}
        className="menu"
        role="menu"
        style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {entries.map((entry, index) => {
          if (entry === 'separator') return <hr key={index} className="menu-sep" />
          const Icon = entry.icon
          return (
            <button
              key={index}
              role="menuitem"
              className={sub?.index === index ? 'menu-item open' : 'menu-item'}
              data-index={index}
              disabled={entry.disabled}
              aria-haspopup={entry.submenu ? 'menu' : undefined}
              aria-expanded={entry.submenu ? sub?.index === index : undefined}
              tabIndex={-1}
              onMouseEnter={(e) => {
                if (entry.submenu && !entry.disabled) openSub(index, e.currentTarget, false)
                else setSub(null)
              }}
              onClick={(e) => select(entry, index, e.currentTarget, e.detail === 0)}
            >
              <span className="menu-icon" aria-hidden>
                {Icon && <Icon size={15} />}
              </span>
              <span className="menu-label">{entry.label}</span>
              {entry.submenu && <ChevronRight size={14} aria-hidden />}
            </button>
          )
        })}
      </div>
      {sub && subEntry !== 'separator' && subEntry?.submenu && (
        <Panel
          key={sub.index}
          entries={subEntry.submenu}
          x={sub.rect.right - 2}
          y={sub.rect.top - 5}
          flipX={pos.left + 2}
          autoFocus={sub.focus}
          onBack={() => {
            setSub(null)
            items(ref.current!)
              .find((b) => Number(b.dataset.index) === sub.index)
              ?.focus()
          }}
        />
      )}
    </>
  )
}

/** Menu konteks global; isinya diatur lewat openMenu() di menu.ts. */
export function ContextMenu(): React.JSX.Element | null {
  const m = useStore(menu)

  useEffect(() => {
    if (!m) return
    const outside = (e: Event): void => {
      if (!(e.target instanceof Element) || !e.target.closest('.menu')) closeMenu()
    }
    const close = (): void => closeMenu()
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('wheel', outside, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', outside, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [m])

  if (!m) return null
  return <Panel key={m.id} entries={m.entries} x={m.x} y={m.y} autoFocus />
}
