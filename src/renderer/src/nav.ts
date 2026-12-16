import { createStore, useStore } from './store'

/** Navigasi antar-view berbasis state (tanpa library router). */
export type View =
  | { name: 'tracks' }
  | { name: 'albums' }
  | { name: 'album'; id: number }
  | { name: 'artists' }
  | { name: 'artist'; id: number }
  | { name: 'settings' }

const MAX_HISTORY = 50
const history = createStore<View[]>([{ name: 'tracks' }])

export function useView(): { view: View; canGoBack: boolean } {
  const stack = useStore(history)
  return { view: stack[stack.length - 1], canGoBack: stack.length > 1 }
}

/** Buka view detail (bisa kembali dengan back()). */
export function navigate(view: View): void {
  history.set((s) => [...s, view].slice(-MAX_HISTORY))
}

/** Pindah ke view utama dari sidebar (riwayat direset). */
export function goRoot(view: View): void {
  history.set([view])
}

export function back(): void {
  history.set((s) => (s.length > 1 ? s.slice(0, -1) : s))
}

/** View utama (sidebar) yang aktif untuk view apa pun. */
export function rootOf(view: View): View['name'] {
  if (view.name === 'album') return 'albums'
  if (view.name === 'artist') return 'artists'
  return view.name
}
