import { trackUrl } from '../../shared/media'
import { FetchFailed, LoudnessAnalyzer, START_DELAY_MS } from './audio/analyzer'

/**
 * Sambungan penganalisis loudness ke IPC, fetch, dan dekoder Chromium (normalisasi volume N3).
 * Mulai ±5 detik setelah app dibuka bila sakelar normalisasi aktif; jalan lagi saat ada lagu
 * baru / berubah dari pemindaian.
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
  yieldNow: () => new Promise((r) => setTimeout(r, 0)),
  now: () => performance.now()
})

let started = false

export async function startLoudnessAnalyzer(): Promise<void> {
  if (started) return
  started = true
  window.api.on('library:changed', (c) => {
    if (c.added.length > 0 || c.updated.length > 0) loudnessAnalyzer.kick()
  })
  const r = await window.api.invoke('settings:getNormalize')
  loudnessAnalyzer.setEnabled(r.ok ? r.data : true, START_DELAY_MS)
}
