import { normalizeGain } from '../../shared/loudness'
import { trackUrl } from '../../shared/media'
import { FetchFailed, LoudnessAnalyzer, START_DELAY_MS } from './audio/analyzer'
import { engine } from './audio/engine'
import { createStore, useStore } from './store'

/**
 * Normalisasi volume di renderer (docs/specs/normalisasi-volume.md):
 * - N3: penganalisis loudness disambung ke IPC, fetch, dan dekoder Chromium. Mulai ±5 detik setelah
 *   app dibuka bila sakelar aktif; jalan lagi saat ada lagu baru / berubah dari pemindaian.
 * - N4: gain per lagu untuk engine, sakelar di Pengaturan.
 */
export const loudnessAnalyzer = new LoudnessAnalyzer({
  async pending(limit) {
    const r = await window.api.invoke('loudness:pending', { limit })
    if (!r.ok) throw new Error(r.error.message)
    return r.data
  },
  async save(p, result) {
    const r = await window.api.invoke('loudness:save', {
      trackId: p.id,
      fingerprint: p.fingerprint,
      lufs: result?.lufs ?? null,
      peak: result?.peak ?? null
    })
    if (!r.ok) throw new Error(r.error.message)
  },
  async decode(p, sampleRate) {
    let data: ArrayBuffer
    try {
      const res = await fetch(trackUrl(p.id))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      data = await res.arrayBuffer()
    } catch (err) {
      throw new FetchFailed(err instanceof Error ? err.message : String(err))
    }
    // Konteks hanya dipakai untuk dekode; hasilnya di-resample ke `sampleRate`.
    return new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(data)
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  deadline: (ms) => new Promise((r) => setTimeout(r, ms)),
  yieldNow: () => new Promise((r) => setTimeout(r, 0)),
  now: () => performance.now()
})

let started = false

export async function startLoudnessAnalyzer(): Promise<void> {
  if (started) return
  started = true
  window.api.on('library:changed', (c) => {
    for (const id of c.updated) gainCache.delete(id) // file berubah → hasil lama sudah dibuang
    if (c.added.length > 0 || c.updated.length > 0) loudnessAnalyzer.kick()
  })
  const r = await window.api.invoke('settings:getNormalize')
  const enabled = r.ok ? r.data : true
  enabledStore.set(enabled)
  // Lagu terakhir bisa sudah dimuat (player.restore) sebelum sakelar terbaca.
  gainCache.clear()
  void refreshCurrentGain()
  loudnessAnalyzer.setEnabled(enabled, START_DELAY_MS)
}

// ---------- normalisasi saat memutar (N4) ----------

const enabledStore = createStore<boolean | null>(null)
/** Gain per lagu; dikosongkan saat hasil lagu berubah atau sakelar diubah. */
const gainCache = new Map<number, number>()

async function gainFor(trackId: number): Promise<number> {
  if (enabledStore.get() === false) return 1
  const cached = gainCache.get(trackId)
  if (cached !== undefined) return cached
  const r = await window.api.invoke('loudness:get', { trackId })
  const g = r.ok ? normalizeGain(r.data.lufs, r.data.peak) : 1
  gainCache.set(trackId, g)
  return g
}

/** Terapkan ulang gain ke lagu yang sedang dimuat (dihaluskan). */
async function refreshCurrentGain(): Promise<void> {
  const id = engine.getSnapshot().trackId
  if (id !== null) engine.setTrackGain(await gainFor(id))
}

engine.setGainResolver(gainFor)
loudnessAnalyzer.onAnalyzed((id) => {
  gainCache.delete(id)
  if (id === engine.getSnapshot().trackId) void refreshCurrentGain()
})

/** null = belum dimuat dari pengaturan. */
export function useNormalizeEnabled(): boolean | null {
  return useStore(enabledStore)
}

export async function setNormalizeEnabled(enabled: boolean): Promise<void> {
  const prev = enabledStore.get()
  enabledStore.set(enabled)
  gainCache.clear()
  const r = await window.api.invoke('settings:setNormalize', { enabled })
  if (!r.ok) {
    enabledStore.set(prev)
    throw new Error(r.error.message)
  }
  loudnessAnalyzer.setEnabled(enabled)
  await refreshCurrentGain()
}
