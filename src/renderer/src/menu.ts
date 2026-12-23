import type { LucideIcon } from 'lucide-react'
import { createStore } from './store'

/** Menu konteks (klik kanan / tombol). Satu menu terbuka pada satu waktu. */
export interface MenuItem {
  label: string
  icon?: LucideIcon
  onSelect?: () => void
  disabled?: boolean
  submenu?: MenuEntry[]
}

export type MenuEntry = MenuItem | 'separator'

export interface OpenMenu {
  id: number
  x: number
  y: number
  entries: MenuEntry[]
  /** Elemen yang difokus sebelum menu dibuka; fokus dikembalikan saat menu ditutup. */
  returnFocus: HTMLElement | null
}

export const menu = createStore<OpenMenu | null>(null)
let seq = 0

export function openMenu(x: number, y: number, entries: MenuEntry[]): void {
  const active = document.activeElement
  menu.set({
    id: ++seq,
    x,
    y,
    entries,
    returnFocus: active instanceof HTMLElement ? active : null
  })
}

/** Buka menu tepat di bawah sebuah tombol. */
export function openMenuBelow(el: HTMLElement, entries: MenuEntry[]): void {
  el.focus()
  const r = el.getBoundingClientRect()
  openMenu(r.left, r.bottom + 4, entries)
}

export function closeMenu(restoreFocus = false): void {
  const m = menu.get()
  if (!m) return
  menu.set(null)
  if (restoreFocus && m.returnFocus?.isConnected) m.returnFocus.focus()
}
