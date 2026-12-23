import { describe, expect, it } from 'vitest'
import {
  LoudnessMeter,
  NORMALIZE_DEFAULTS,
  dbToGain,
  gainToDb,
  kWeightingFilters,
  measureLoudness,
  normalizeGain
} from '../src/shared/loudness'

/** Sinus `freq` Hz dengan puncak `db` dBFS, `seconds` detik. */
function sine(rate: number, seconds: number, db: number, freq = 1000): Float32Array {
  const out = new Float32Array(Math.round(rate * seconds))
  const amp = dbToGain(db)
  const w = (2 * Math.PI * freq) / rate
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin(w * i)
  return out
}

function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

const stereo = (x: Float32Array): Float32Array[] => [x, x.slice()]

describe('kWeightingFilters', () => {
  it('pada 48 kHz sama dengan tabel BS.1770-4', () => {
    const [s, h] = kWeightingFilters(48000)
    expect(s.b0).toBeCloseTo(1.53512485958697, 6)
    expect(s.b1).toBeCloseTo(-2.69169618940638, 6)
    expect(s.b2).toBeCloseTo(1.19839281085285, 6)
    expect(s.a1).toBeCloseTo(-1.69065929318241, 6)
    expect(s.a2).toBeCloseTo(0.73248077421585, 6)
    expect([h.b0, h.b1, h.b2]).toEqual([1, -2, 1])
    expect(h.a1).toBeCloseTo(-1.99004745483398, 6)
    expect(h.a2).toBeCloseTo(0.99007225036621, 6)
  })
})

describe('measureLoudness', () => {
  it('sinus 1 kHz stereo −23 dBFS → −23,0 LUFS (48 kHz dan 44,1 kHz)', () => {
    for (const rate of [48000, 44100]) {
      const r = measureLoudness(stereo(sine(rate, 20, -23)), rate)
      expect(r.lufs).not.toBeNull()
      expect(Math.abs(r.lufs! + 23)).toBeLessThan(0.1)
    }
  })

  it('sinus −33 dBFS → −33,0 LUFS (skala linear)', () => {
    const r = measureLoudness(stereo(sine(48000, 10, -33)), 48000)
    expect(Math.abs(r.lufs! + 33)).toBeLessThan(0.1)
  })

  it('mono dihitung sebagai dual-mono: sama dengan stereo', () => {
    const r = measureLoudness([sine(44100, 10, -23)], 44100)
    expect(Math.abs(r.lufs! + 23)).toBeLessThan(0.1)
  })

  it('gerbang relatif: bagian −36 dBFS di awal dan akhir tidak ikut dihitung', () => {
    const rate = 48000
    const x = concat(sine(rate, 10, -36), sine(rate, 20, -23), sine(rate, 10, -36))
    const r = measureLoudness(stereo(x), rate)
    expect(Math.abs(r.lufs! + 23)).toBeLessThan(0.1)
  })

  it('gerbang absolut: hening panjang tidak menurunkan hasil', () => {
    const rate = 48000
    const x = concat(sine(rate, 10, -23), new Float32Array(rate * 10))
    const r = measureLoudness(stereo(x), rate)
    expect(Math.abs(r.lufs! + 23)).toBeLessThan(0.1)
  })

  it('hening atau lebih pendek dari 400 ms → lufs null', () => {
    expect(measureLoudness(stereo(new Float32Array(48000 * 5)), 48000).lufs).toBeNull()
    expect(measureLoudness(stereo(sine(48000, 0.3, -10)), 48000).lufs).toBeNull()
  })

  it('puncak = amplitudo sampel terbesar sebelum filter', () => {
    const r = measureLoudness(stereo(sine(48000, 2, gainToDb(0.5))), 48000)
    expect(r.peak).toBeCloseTo(0.5, 3)
  })

  it('dikirim per potongan acak → hasil sama dengan sekali kirim', () => {
    const rate = 44100
    const x = concat(sine(rate, 3, -20, 440), sine(rate, 4, -12, 3000))
    const whole = measureLoudness(stereo(x), rate)
    const meter = new LoudnessMeter(rate, 2)
    let i = 0
    for (const size of [1, 777, 4410, 12345, 99999]) {
      meter.process(stereo(x.subarray(i, i + size)))
      i += size
    }
    meter.process(stereo(x.subarray(i)))
    const parts = meter.result()
    expect(parts.lufs).toBeCloseTo(whole.lufs!, 9)
    expect(parts.peak).toBe(whole.peak)
  })

  it('menolak kanal yang tidak cocok', () => {
    const meter = new LoudnessMeter(48000, 2)
    expect(() => meter.process([new Float32Array(10)])).toThrow()
    expect(() => meter.process([new Float32Array(10), new Float32Array(9)])).toThrow()
    expect(() => new LoudnessMeter(0, 2)).toThrow()
  })
})

describe('normalizeGain', () => {
  const db = (g: number): number => gainToDb(g)

  it('lagu keras diturunkan ke target −14 LUFS', () => {
    expect(db(normalizeGain(-8, 1))).toBeCloseTo(-6, 9)
  })

  it('lagu pelan dinaikkan, paling banyak +6 dB', () => {
    expect(db(normalizeGain(-17, 0.1))).toBeCloseTo(3, 9)
    expect(db(normalizeGain(-30, 0.1))).toBeCloseTo(6, 9)
  })

  it('kenaikan berhenti sebelum puncak melewati −1 dBFS', () => {
    const peak = dbToGain(-3) // ruang naik cuma 2 dB
    expect(db(normalizeGain(-20, peak))).toBeCloseTo(2, 9)
  })

  it('puncak sudah di atas batas → tidak dinaikkan, tapi tetap boleh diturunkan', () => {
    expect(normalizeGain(-20, 1)).toBe(1)
    expect(db(normalizeGain(-10, 1))).toBeCloseTo(-4, 9)
  })

  it('tanpa data → 1', () => {
    expect(normalizeGain(null, null)).toBe(1)
    expect(normalizeGain(undefined, 0.5)).toBe(1)
    expect(normalizeGain(Number.NEGATIVE_INFINITY, 0.5)).toBe(1)
  })

  it('opsi bisa diganti', () => {
    const g = normalizeGain(-20, 0.1, { ...NORMALIZE_DEFAULTS, targetLufs: -18 })
    expect(db(g)).toBeCloseTo(2, 9)
  })
})
