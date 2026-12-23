/**
 * Pengukur tingkat keras lagu untuk normalisasi volume
 * (rencana: docs/specs/normalisasi-volume.md).
 *
 * Metode ITU-R BS.1770-4 / EBU R128:
 *   1. Tiap kanal disaring K-weighting (dua biquad: high-shelf + high-pass).
 *   2. Rata-rata kuadrat per blok 400 ms, blok tumpang-tindih 75 % (geser 100 ms).
 *   3. Gerbang absolut −70 LUFS, lalu gerbang relatif −10 LU di bawah rata-rata.
 *   4. Hasil: −0,691 + 10·log10(rata-rata energi blok yang lolos).
 *
 * Tanpa dependensi DOM / Node, supaya bisa dipakai di Web Worker dan dites di Node.
 */

export interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

export interface LoudnessResult {
  /** Loudness terintegrasi (LUFS); null bila terlalu pendek atau hening. */
  lufs: number | null
  /** Puncak sampel absolut 0..1+ (sebelum filter). */
  peak: number
}

/**
 * Versi algoritma analisis. Naikkan bila cara mengukur berubah: lagu yang dianalisis dengan versi
 * lama otomatis dianalisis ulang.
 */
export const LOUDNESS_VERSION = 1

const BLOCK_SUBS = 4 // blok 400 ms = 4 sub-blok 100 ms
const ABSOLUTE_GATE = -70
const RELATIVE_GATE = -10

export const dbToGain = (db: number): number => 10 ** (db / 20)
export const gainToDb = (g: number): number => 20 * Math.log10(g)

const energyToLufs = (z: number): number => -0.691 + 10 * Math.log10(z)

/**
 * Koefisien K-weighting untuk sample rate apa pun (rumus seperti libebur128). Pada 48 kHz hasilnya
 * sama dengan tabel di BS.1770.
 */
export function kWeightingFilters(sampleRate: number): [Biquad, Biquad] {
  // Tahap 1: high-shelf (+4 dB di frekuensi tinggi, model kepala manusia).
  const f0 = 1681.974450955533
  const G = 3.999843853973347
  const Q = 0.7071752369554196
  let K = Math.tan((Math.PI * f0) / sampleRate)
  const Vh = 10 ** (G / 20)
  const Vb = Vh ** 0.4996667741545416
  let a0 = 1 + K / Q + K * K
  const shelf: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0
  }

  // Tahap 2: high-pass (RLB), membuang frekuensi sangat rendah.
  const f1 = 38.13547087602444
  const Q1 = 0.5003270373238773
  K = Math.tan((Math.PI * f1) / sampleRate)
  a0 = 1 + K / Q1 + K * K
  const highPass: Biquad = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q1 + K * K) / a0
  }
  return [shelf, highPass]
}

/**
 * Pengukur bertahap: data boleh dikirim per potongan (`process` berkali-kali), hasilnya sama
 * dengan sekali kirim. Kanal 1 (mono) dihitung sebagai dual-mono, karena diputar di dua speaker.
 */
export class LoudnessMeter {
  private readonly channels: number
  private readonly subLen: number
  private readonly filters: [Biquad, Biquad]
  /** Status filter per kanal: [x1, x2, y1, y2] tahap 1 lalu tahap 2. */
  private readonly state: Float64Array[]
  private readonly weight: number
  private subSum = 0 // jumlah kuadrat sub-blok berjalan (semua kanal, sudah diberi bobot)
  private subPos = 0
  private readonly subs: number[] = [] // energi per sub-blok 100 ms
  private peak = 0

  constructor(sampleRate: number, channels: number) {
    if (!(sampleRate > 0) || !(channels > 0)) throw new Error('sampleRate / channels tidak valid')
    this.channels = channels
    this.subLen = Math.round(sampleRate / 10)
    this.filters = kWeightingFilters(sampleRate)
    this.state = Array.from({ length: channels }, () => new Float64Array(8))
    // Bobot BS.1770: L/R/C = 1. Surround tidak dibedakan (lagu praktis stereo / mono).
    this.weight = channels === 1 ? 2 : 1
  }

  /** `data[c]` = sampel kanal c; semua kanal harus sama panjang. */
  process(data: readonly Float32Array[]): void {
    if (data.length !== this.channels) throw new Error('Jumlah kanal tidak cocok')
    const n = data[0].length
    for (const ch of data) if (ch.length !== n) throw new Error('Panjang kanal tidak sama')

    const [s, h] = this.filters
    let i = 0
    while (i < n) {
      const take = Math.min(n - i, this.subLen - this.subPos)
      for (let c = 0; c < this.channels; c++) {
        const x = data[c]
        const st = this.state[c]
        let [x1, x2, y1, y2, u1, u2, v1, v2] = st
        let sum = 0
        let peak = this.peak
        for (let k = i; k < i + take; k++) {
          const x0 = x[k]
          const ax = x0 < 0 ? -x0 : x0
          if (ax > peak) peak = ax
          const y0 = s.b0 * x0 + s.b1 * x1 + s.b2 * x2 - s.a1 * y1 - s.a2 * y2
          x2 = x1
          x1 = x0
          y2 = y1
          y1 = y0
          const v0 = h.b0 * y0 + h.b1 * u1 + h.b2 * u2 - h.a1 * v1 - h.a2 * v2
          u2 = u1
          u1 = y0
          v2 = v1
          v1 = v0
          sum += v0 * v0
        }
        st[0] = x1
        st[1] = x2
        st[2] = y1
        st[3] = y2
        st[4] = u1
        st[5] = u2
        st[6] = v1
        st[7] = v2
        this.peak = peak
        this.subSum += sum * this.weight
      }
      this.subPos += take
      i += take
      if (this.subPos === this.subLen) {
        this.subs.push(this.subSum / this.subLen)
        this.subSum = 0
        this.subPos = 0
      }
    }
  }

  result(): LoudnessResult {
    // Sub-blok terakhir yang belum penuh diabaikan (sesuai BS.1770: hanya blok utuh).
    const blocks: number[] = []
    for (let j = 0; j + BLOCK_SUBS <= this.subs.length; j++) {
      let z = 0
      for (let k = 0; k < BLOCK_SUBS; k++) z += this.subs[j + k]
      blocks.push(z / BLOCK_SUBS)
    }
    const aboveAbs = blocks.filter((z) => z > 0 && energyToLufs(z) > ABSOLUTE_GATE)
    if (aboveAbs.length === 0) return { lufs: null, peak: this.peak }

    const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length
    const relThreshold = energyToLufs(mean(aboveAbs)) + RELATIVE_GATE
    const gated = aboveAbs.filter((z) => energyToLufs(z) > relThreshold)
    if (gated.length === 0) return { lufs: null, peak: this.peak }
    return { lufs: energyToLufs(mean(gated)), peak: this.peak }
  }
}

/** Ukur sekali jalan (seluruh lagu sudah terdekode). */
export function measureLoudness(data: readonly Float32Array[], sampleRate: number): LoudnessResult {
  const meter = new LoudnessMeter(sampleRate, data.length)
  meter.process(data)
  return meter.result()
}

export interface NormalizeOptions {
  /** Target loudness (LUFS). */
  targetLufs: number
  /** Kenaikan paling besar (dB) untuk lagu yang pelan. */
  maxBoostDb: number
  /** Puncak tertinggi setelah dinaikkan (dBFS), supaya tidak pecah. */
  peakCeilingDb: number
}

export const NORMALIZE_DEFAULTS: NormalizeOptions = {
  targetLufs: -14,
  maxBoostDb: 6,
  peakCeilingDb: -1
}

/**
 * Gain linear untuk satu lagu. Lagu keras selalu boleh diturunkan; lagu pelan dinaikkan paling
 * banyak `maxBoostDb` dan tidak sampai puncaknya melewati `peakCeilingDb`. Tanpa data → 1.
 */
export function normalizeGain(
  lufs: number | null | undefined,
  peak: number | null | undefined,
  opts: NormalizeOptions = NORMALIZE_DEFAULTS
): number {
  if (lufs == null || !Number.isFinite(lufs)) return 1
  const g = dbToGain(Math.min(opts.targetLufs - lufs, opts.maxBoostDb))
  if (g <= 1) return g
  if (peak == null || !(peak > 0)) return g
  return Math.min(g, Math.max(1, dbToGain(opts.peakCeilingDb) / peak))
}
