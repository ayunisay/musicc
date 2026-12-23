import { createStore } from './store'

/** Pesan singkat di bawah layar (mis. "12 lagu ditambahkan"), hilang sendiri. */
export interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
}

export const toast = createStore<Toast | null>(null)

const DURATION_MS = 3500
let seq = 0
let timer: ReturnType<typeof setTimeout> | undefined

export function showToast(text: string, kind: Toast['kind'] = 'info'): void {
  const id = ++seq
  toast.set({ id, text, kind })
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (toast.get()?.id === id) toast.set(null)
  }, DURATION_MS)
}
