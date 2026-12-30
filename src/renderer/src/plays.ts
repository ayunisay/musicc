import { engine } from './audio/engine'
import { PlayTracker } from './audio/playTracker'
import { createStore, useStore } from './store'

/** Naik setiap ada putaran baru tercatat, supaya halaman Rekap memuat ulang. */
const version = createStore(0)

export function usePlaysVersion(): number {
  return useStore(version)
}

let started = false

export function startPlayTracking(): void {
  if (started) return
  started = true
  const tracker = new PlayTracker({
    async start(trackId, listenedMs) {
      const r = await window.api.invoke('plays:start', { trackId, listenedMs })
      if (!r.ok) {
        console.error('[rekap]', r.error.message)
        return null
      }
      version.set((v) => v + 1)
      return r.data.playId
    },
    async update(playId, listenedMs) {
      const r = await window.api.invoke('plays:update', { playId, listenedMs })
      if (!r.ok) console.error('[rekap]', r.error.message)
    },
    now: () => performance.now()
  })
  engine.subscribe(() => tracker.observe(engine.getSnapshot()))
}
