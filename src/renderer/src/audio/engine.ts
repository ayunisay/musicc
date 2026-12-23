import { trackUrl } from '../../../shared/media'

/**
 * Audio engine (tahap 0.5).
 *
 * Graf:  <audio> → MediaElementSource → fade → norm → [slot DSP] → master → output
 *
 * - `fade`   : diramp 0↔1 saat play/pause/seek/ganti lagu supaya tidak ada bunyi klik.
 * - `norm`   : gain per lagu dari normalisasi volume (docs/specs/normalisasi-volume.md). Diatur
 *              saat lagu dimuat (fade masih 0, jadi tanpa lompatan), atau dihaluskan bila berubah
 *              saat diputar (sakelar diubah / analisis lagu aktif baru selesai).
 * - slot DSP : `dspIn → dspOut`, sekarang pass-through. EQ (M3) disisipkan lewat `insertDsp()`.
 * - `master` : volume pengguna (kurva kuadrat supaya terasa linear di telinga).
 *
 * Semua perintah diserialkan dalam satu antrean supaya klik beruntun tidak saling tabrak.
 */

export type PlaybackState = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'

export interface EngineSnapshot {
  state: PlaybackState
  trackId: number | null
  currentTime: number
  duration: number
  volume: number // 0..1 (nilai slider, sebelum kurva)
  error: string | null
}

const FADE_S = 0.03
const SEEK_FADE_S = 0.015
const VOLUME_KEY = 'musicc.volume'

const MEDIA_ERRORS: Record<number, string> = {
  1: 'Pemutaran dibatalkan',
  2: 'Gagal membaca file lagu',
  3: 'File lagu rusak atau tidak bisa didekode',
  4: 'Format tidak didukung atau file tidak ditemukan'
}

/** Kurva volume: slider linear → gain kuadrat (lebih natural di telinga). */
export const volumeToGain = (v: number): number => Math.min(1, Math.max(0, v)) ** 2

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export class AudioEngine {
  private readonly el: HTMLAudioElement
  private ctx: AudioContext | null = null
  private fade: GainNode | null = null
  private norm: GainNode | null = null
  private gainFor: (trackId: number) => Promise<number> = async () => 1
  private master: GainNode | null = null
  private dspIn: GainNode | null = null
  private dspOut: GainNode | null = null
  private dsp: { input: AudioNode; output: AudioNode } | null = null

  private snap: EngineSnapshot
  private readonly listeners = new Set<() => void>()
  private readonly endedListeners = new Set<() => void>()
  private chain: Promise<unknown> = Promise.resolve()
  private seekTarget: number | null = null

  constructor() {
    const saved = Number(localStorage.getItem(VOLUME_KEY))
    this.snap = {
      state: 'idle',
      trackId: null,
      currentTime: 0,
      duration: 0,
      volume: Number.isFinite(saved) && localStorage.getItem(VOLUME_KEY) !== null ? saved : 0.8,
      error: null
    }

    this.el = new Audio()
    this.el.crossOrigin = 'anonymous' // wajib: tanpa CORS, Web Audio membisukan media lintas-origin
    this.el.preload = 'auto'
    this.el.hidden = true
    this.el.dataset.musicc = 'engine'
    document.body.appendChild(this.el) // terlihat di DevTools untuk debugging

    const on = (type: string, fn: () => void): void => this.el.addEventListener(type, fn)
    on('playing', () => this.set({ state: 'playing', error: null }))
    on('pause', () => {
      if (!this.el.ended && this.snap.state !== 'loading') this.set({ state: 'paused' })
    })
    on('ended', () => {
      this.set({ state: 'ended', currentTime: this.el.duration || 0 })
      this.endedListeners.forEach((l) => l())
    })
    on('timeupdate', () => this.set({ currentTime: this.el.currentTime }))
    on('durationchange', () =>
      this.set({ duration: Number.isFinite(this.el.duration) ? this.el.duration : 0 })
    )
    on('error', () => {
      const code = this.el.error?.code ?? 0
      this.set({ state: 'error', error: MEDIA_ERRORS[code] ?? 'Gagal memutar lagu' })
    })
  }

  // ---------- state untuk React (useSyncExternalStore) ----------

  /** Dipanggil saat lagu selesai diputar sampai habis (untuk lanjut ke lagu berikutnya). */
  onEnded(fn: () => void): () => void {
    this.endedListeners.add(fn)
    return () => this.endedListeners.delete(fn)
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getSnapshot = (): EngineSnapshot => this.snap

  private set(patch: Partial<EngineSnapshot>): void {
    this.snap = { ...this.snap, ...patch }
    this.listeners.forEach((l) => l())
  }

  // ---------- graf audio ----------

  /** Dibuat saat pertama kali play (AudioContext butuh gestur pengguna). */
  private ensureGraph(): AudioContext {
    if (this.ctx) return this.ctx
    const ctx = new AudioContext()
    const source = ctx.createMediaElementSource(this.el)
    this.fade = ctx.createGain()
    this.norm = ctx.createGain()
    this.dspIn = ctx.createGain()
    this.dspOut = ctx.createGain()
    this.master = ctx.createGain()
    this.fade.gain.value = 0
    this.master.gain.value = volumeToGain(this.snap.volume)

    source.connect(this.fade)
    this.fade.connect(this.norm)
    this.norm.connect(this.dspIn)
    this.dspIn.connect(this.dspOut) // pass-through sampai EQ disisipkan
    this.dspOut.connect(this.master)
    this.master.connect(ctx.destination)
    this.ctx = ctx
    return ctx
  }

  /** Sumber gain normalisasi per lagu; dipanggil setiap lagu dimuat. Gagal → 1. */
  setGainResolver(fn: (trackId: number) => Promise<number>): void {
    this.gainFor = fn
  }

  /** Ubah gain lagu yang sedang dimuat, dihaluskan ±0,1 dtk supaya tidak terasa melompat. */
  setTrackGain(gain: number): void {
    if (!this.ctx || !this.norm || !Number.isFinite(gain)) return
    const g = this.norm.gain
    g.cancelScheduledValues(this.ctx.currentTime)
    g.setTargetAtTime(gain, this.ctx.currentTime, 0.1)
    this.el.dataset.gain = gain.toFixed(4) // terlihat di DevTools (debugging / uji jalan)
  }

  /** Gain normalisasi saat ini (untuk debugging / uji jalan). */
  get trackGain(): number {
    return this.norm?.gain.value ?? 1
  }

  /** Sisipkan rantai DSP (mis. EQ) di slot: dspIn → input … output → dspOut. */
  insertDsp(input: AudioNode, output: AudioNode): void {
    this.ensureGraph()
    this.removeDsp()
    this.dspIn!.disconnect()
    this.dspIn!.connect(input)
    output.connect(this.dspOut!)
    this.dsp = { input, output }
  }

  removeDsp(): void {
    if (!this.dsp || !this.dspIn) return
    this.dspIn.disconnect()
    this.dsp.output.disconnect(this.dspOut!)
    this.dspIn.connect(this.dspOut!)
    this.dsp = null
  }

  /**
   * Nyalakan graf audio lebih awal. Di Windows perangkat output butuh ±1,5 detik sejak
   * AudioContext pertama dibuat sampai benar-benar mengeluarkan suara (terukur di uji jalan),
   * jadi dilakukan saat app dibuka, bukan saat tombol putar ditekan.
   */
  warmUp(): void {
    const ctx = this.ensureGraph()
    if (ctx.state !== 'running') ctx.resume().catch(() => undefined)
  }

  get audioContext(): AudioContext {
    return this.ensureGraph()
  }

  private async rampFade(to: number, seconds: number): Promise<void> {
    if (!this.ctx || !this.fade) return
    const g = this.fade.gain
    const t = this.ctx.currentTime
    g.cancelScheduledValues(t)
    g.setValueAtTime(g.value, t)
    g.linearRampToValueAtTime(to, t + seconds)
    await sleep(seconds * 1000 + 5)
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn)
    this.chain = run.catch(() => undefined)
    return run
  }

  // ---------- perintah ----------

  /**
   * Muat lagu; langsung diputar bila `autoplay`. `startAt` (detik) dipakai untuk melanjutkan
   * posisi terakhir setelah app dibuka ulang.
   */
  load(trackId: number, opts: { autoplay?: boolean; startAt?: number } = {}): Promise<void> {
    const { autoplay = true, startAt = 0 } = opts
    return this.enqueue(async () => {
      if (!this.el.paused) await this.rampFade(0, FADE_S)
      this.el.pause()
      this.set({ state: 'loading', trackId, currentTime: 0, duration: 0, error: null })
      // Fade sudah 0: gain lagu baru dipasang langsung, tanpa lompatan yang terdengar.
      const gain = await this.gainFor(trackId).catch(() => 1)
      const ctx = this.ensureGraph()
      this.norm!.gain.cancelScheduledValues(ctx.currentTime)
      const g = Number.isFinite(gain) ? gain : 1
      this.norm!.gain.setValueAtTime(g, ctx.currentTime)
      this.el.dataset.gain = g.toFixed(4)
      this.el.src = trackUrl(trackId)
      this.el.load()
      if (startAt > 0) {
        await this.seekElement(startAt)
        this.set({ currentTime: this.el.currentTime })
      }
      if (autoplay) await this.startPlayback()
      else this.set({ state: 'paused' })
    })
  }

  /** Putar ulang lagu aktif dari awal (repeat one / "sebelumnya" setelah 3 detik). */
  restart(): Promise<void> {
    return this.enqueue(async () => {
      if (this.snap.trackId === null) return
      const playing = !this.el.paused
      if (playing) await this.rampFade(0, SEEK_FADE_S)
      await this.seekElement(0)
      this.set({ currentTime: 0 })
      if (playing) await this.rampFade(1, SEEK_FADE_S)
      else await this.startPlayback()
    })
  }

  /** Hentikan dan kosongkan (antrean habis / dikosongkan). */
  stop(): Promise<void> {
    return this.enqueue(async () => {
      if (!this.el.paused) await this.rampFade(0, FADE_S)
      this.el.pause()
      this.el.removeAttribute('src')
      this.el.load()
      this.set({ state: 'idle', trackId: null, currentTime: 0, duration: 0, error: null })
    })
  }

  play(): Promise<void> {
    return this.enqueue(async () => {
      if (this.snap.trackId === null || !this.el.paused) return
      if (this.el.ended) this.el.currentTime = 0
      await this.startPlayback()
    })
  }

  pause(): Promise<void> {
    return this.enqueue(async () => {
      if (this.el.paused) return
      await this.rampFade(0, FADE_S)
      this.el.pause()
    })
  }

  toggle(): Promise<void> {
    return this.el.paused ? this.play() : this.pause()
  }

  /** Seek ke detik `t`. Saat slider digeser, hanya target terakhir yang dieksekusi. */
  seek(t: number): Promise<void> {
    this.seekTarget = t
    return this.enqueue(async () => {
      const target = this.seekTarget
      if (target === null) return // sudah ditangani oleh seek yang lebih baru
      this.seekTarget = null
      const clamped = Math.max(0, Math.min(target, this.el.duration || target))
      const playing = !this.el.paused
      if (playing) await this.rampFade(0, SEEK_FADE_S)
      await this.seekElement(clamped)
      this.set({ currentTime: clamped })
      if (playing) await this.rampFade(1, SEEK_FADE_S)
    })
  }

  setVolume(v: number): void {
    const volume = Math.min(1, Math.max(0, v))
    localStorage.setItem(VOLUME_KEY, String(volume))
    this.set({ volume })
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(volumeToGain(volume), this.ctx.currentTime, 0.015)
    }
  }

  private async startPlayback(): Promise<void> {
    const ctx = this.ensureGraph()
    this.fade!.gain.cancelScheduledValues(ctx.currentTime)
    this.fade!.gain.setValueAtTime(0, ctx.currentTime)
    try {
      if (ctx.state !== 'running') await ctx.resume()
      await this.el.play()
    } catch (err) {
      // Error media dilaporkan lewat event 'error'; ini untuk penolakan lain (mis. autoplay).
      if (this.snap.state !== 'error') {
        this.set({ state: 'error', error: err instanceof Error ? err.message : String(err) })
      }
      return
    }
    await this.rampFade(1, FADE_S)
  }

  private seekElement(t: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        this.el.removeEventListener('seeked', done)
        resolve()
      }
      this.el.addEventListener('seeked', done)
      this.el.currentTime = t
      setTimeout(done, 2000) // jangan menggantung bila 'seeked' tidak pernah datang
    })
  }
}

/** Satu engine untuk seluruh app. */
export const engine = new AudioEngine()
