import type { UpdateStatus } from '../../shared/types'
import { createStore, useStore } from './store'
import { showToast } from './toast'

// Status pembaruan otomatis (M4), dari event 'update:status' main process.
const status = createStore<UpdateStatus>({ state: 'idle' })

window.api.on('update:status', (s) => {
  const was = status.get().state
  status.set(s)
  if (s.state === 'ready' && was !== 'ready') {
    showToast(`Musicc ${s.version} siap dipasang. Buka Pengaturan untuk memperbarui.`)
  }
})
void window.api.invoke('update:status').then((r) => {
  if (r.ok) status.set(r.data)
})

export function useUpdateStatus(): UpdateStatus {
  return useStore(status)
}

export async function checkForUpdates(): Promise<void> {
  status.set({ state: 'checking' })
  const r = await window.api.invoke('update:check')
  if (r.ok) status.set(r.data)
  else status.set({ state: 'error', message: r.error.message })
}

export function installUpdate(): void {
  void window.api.invoke('update:install')
}
