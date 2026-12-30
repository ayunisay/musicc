import type { EngineSnapshot } from './engine'

/**
 * Menghitung waktu dengar sungguhan untuk rekap (docs/specs/rekap.md). Satu putaran dicatat setelah
 * didengar 30 detik atau separuh lagu (mana yang lebih dulu); jeda dan lompat posisi tidak dihitung.
 */
export const MIN_LISTEN_MS = 30_000
export const SAVE_EVERY_MS = 15_000
/** Selisih antar-kabar engine yang lebih besar dari ini bukan waktu dengar (mis. laptop tidur). */
const MAX_GAP_MS = 2_000

export interface PlayTrackerDeps {
  /** Mencatat putaran baru; null = gagal. */
  start(trackId: number, listenedMs: number): Promise<number | null>
  update(playId: number, listenedMs: number): Promise<void>
  now(): number
}

interface Session {
  trackId: number
  listenedMs: number
  savedMs: number
  /** null = belum memenuhi syarat dicatat. */
  playId: Promise<number | null> | null
}

type Snap = Pick<EngineSnapshot, 'state' | 'trackId' | 'duration'>

export class PlayTracker {
  private session: Session | null = null
  /** Waktu kabar terakhir selagi memutar; null = sedang tidak memutar. */
  private tick: number | null = null

  constructor(private readonly deps: PlayTrackerDeps) {}

  /** Dipanggil setiap engine memberi kabar (±4× per detik saat memutar). */
  observe(s: Snap): void {
    const now = this.deps.now()
    if (this.session && this.tick !== null) {
      const gap = now - this.tick
      if (gap > 0 && gap <= MAX_GAP_MS) this.session.listenedMs += gap
    }
    this.tick = s.state === 'playing' ? now : null

    if (s.state === 'playing' && s.trackId !== null) {
      if (this.session?.trackId !== s.trackId) {
        this.finish()
        this.session = { trackId: s.trackId, listenedMs: 0, savedMs: 0, playId: null }
      }
      this.save(s.duration, SAVE_EVERY_MS)
    } else if (s.state === 'paused') {
      this.save(s.duration, 1)
    } else {
      // loading / ended / error / idle: putaran ini selesai; memutar lagi = putaran baru.
      this.finish(s.duration)
    }
  }

  private finish(duration = 0): void {
    this.save(duration, 1)
    this.session = null
  }

  private save(duration: number, minDelta: number): void {
    const s = this.session
    if (!s) return
    const ms = Math.round(s.listenedMs)
    if (!s.playId) {
      const need = duration > 0 ? Math.min(MIN_LISTEN_MS, duration * 500) : MIN_LISTEN_MS
      if (ms < need) return
      s.savedMs = ms
      s.playId = this.deps.start(s.trackId, ms)
    } else if (ms - s.savedMs >= minDelta) {
      s.savedMs = ms
      void s.playId.then((id) => (id === null ? undefined : this.deps.update(id, ms)))
    }
  }
}
