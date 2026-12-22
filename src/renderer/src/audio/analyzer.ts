import { LoudnessMeter, type LoudnessResult } from '../../../shared/loudness'
import type { LoudnessPending } from '../../../shared/types'

/**
 * Penganalisis loudness di latar belakang (normalisasi volume, langkah N3 —
 * docs/specs/normalisasi-volume.md).
 *
 * Satu lagu sekaligus: ambil file → dekode (dekoder Chromium) → ukur per potongan 1 detik dengan
 * jeda ke event loop, supaya tampilan tidak macet. Tanpa Web Worker: pengukur bisa bertahap, jadi
 * data hasil dekode tidak perlu disalin ke worker.
 *
 * Modul ini tanpa `window` / DOM supaya bisa dites di Node; sambungan sungguhan ada di
 * `../loudness.ts`.
 */

/** Bentuk minimal AudioBuffer yang dipakai. */
export interface DecodedAudio {
  readonly numberOfChannels: number
  readonly sampleRate: number
  readonly length: number
  getChannelData(channel: number): Float32Array
}

/** Gagal mengambil file (mis. sedang dipindah): dicoba lagi lain kali, tidak ditandai gagal. */
export class FetchFailed extends Error {}

export interface AnalyzerDeps {
  pending(limit: number): Promise<LoudnessPending[]>
  save(p: LoudnessPending, r: LoudnessResult | null): Promise<void>
  /** Melempar FetchFailed bila file tidak bisa diambil; error lain = gagal dekode. */
  decode(p: LoudnessPending, sampleRate: number): Promise<DecodedAudio>
  sleep(ms: number): Promise<void>
  /** Jeda singkat ke event loop di tengah pengukuran. */
  yieldNow(): Promise<void>
  now(): number
}

export const START_DELAY_MS = 5000
export const KICK_DELAY_MS = 1500
export const GAP_MS = 300
const BATCH = 20
const MAX_PENDING = 100 // batas IPC loudness:pending
/** Lagu lebih panjang dari ini tidak dianalisis (hasil dekode terlalu besar di memori). */
export const MAX_DURATION_MS = 30 * 60_000
const LONG_TRACK_MS = 10 * 60_000
const SLICE_MS = 12

/**
 * Sample rate dekode. Lagu biasa 44,1 kHz (±85 MB untuk 4 menit stereo). Lagu panjang (mix,
 * rekaman live) didekode 16 kHz supaya memori tetap wajar; selisih hasilnya kecil karena energi
 * musik di atas 8 kHz sedikit.
 */
export function decodeRateFor(durationMs: number | null): number | null {
  if (durationMs != null && durationMs > MAX_DURATION_MS) return null
  return durationMs != null && durationMs > LONG_TRACK_MS ? 16000 : 44100
}

/** Ukur audio hasil dekode per potongan 1 detik, memberi jeda setiap ±12 ms kerja. */
export async function measureDecoded(
  audio: DecodedAudio,
  yieldNow: () => Promise<void>,
  now: () => number
): Promise<LoudnessResult> {
  const meter = new LoudnessMeter(audio.sampleRate, audio.numberOfChannels)
  const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c))
  const step = audio.sampleRate
  let t = now()
  for (let i = 0; i < audio.length; i += step) {
    meter.process(channels.map((ch) => ch.subarray(i, Math.min(i + step, audio.length))))
    if (now() - t > SLICE_MS) {
      await yieldNow()
      t = now()
    }
  }
  return meter.result()
}

type Listener = (trackId: number) => void

export class LoudnessAnalyzer {
  private enabled = false
  private running = false
  private timer: ReturnType<typeof setTimeout> | null = null
  /** Lagu yang gagal diambil di sesi ini: tidak diulang sampai app dibuka lagi. */
  private readonly skipped = new Set<number>()
  private readonly listeners = new Set<Listener>()

  constructor(private readonly deps: AnalyzerDeps) {}

  /** Dipanggil setiap satu lagu selesai disimpan (untuk status di Pengaturan / gain lagu aktif). */
  onAnalyzed(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  get isRunning(): boolean {
    return this.running
  }

  /** Nyalakan / matikan. Saat dimatikan, lagu yang sedang diukur diselesaikan dulu. */
  setEnabled(enabled: boolean, delayMs = KICK_DELAY_MS): void {
    this.enabled = enabled
    if (enabled) this.kick(delayMs)
    else this.clearTimer()
  }

  /** Ada lagu baru / berubah: jalankan setelah jeda, kalau belum jalan. */
  kick(delayMs = KICK_DELAY_MS): void {
    if (!this.enabled || this.running || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.run()
    }, delayMs)
  }

  /** Satu putaran sampai tidak ada lagu yang perlu dianalisis. Diekspor untuk tes. */
  async run(): Promise<void> {
    if (this.running || !this.enabled) return
    this.running = true
    try {
      for (;;) {
        const batch = (
          await this.deps.pending(Math.min(MAX_PENDING, BATCH + this.skipped.size))
        ).filter((p) => !this.skipped.has(p.id))
        if (batch.length === 0) return
        for (const p of batch.slice(0, BATCH)) {
          if (!this.enabled) return
          await this.analyzeOne(p)
          await this.deps.sleep(GAP_MS)
        }
      }
    } catch (err) {
      console.error('[loudness]', err) // IPC gagal: berhenti, dicoba lagi saat kick berikutnya
    } finally {
      this.running = false
    }
  }

  private async analyzeOne(p: LoudnessPending): Promise<void> {
    const rate = decodeRateFor(p.durationMs)
    let result: LoudnessResult | null = null
    if (rate !== null) {
      try {
        const audio = await this.deps.decode(p, rate)
        result = await measureDecoded(audio, this.deps.yieldNow, this.deps.now)
      } catch (err) {
        if (err instanceof FetchFailed) {
          this.skipped.add(p.id)
          return
        }
        result = null // gagal dekode: ditandai, diputar dengan volume asli
      }
    }
    await this.deps.save(p, result)
    for (const l of this.listeners) l(p.id)
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
}
