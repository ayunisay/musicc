import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FetchFailed,
  LoudnessAnalyzer,
  MAX_ATTEMPTS,
  MAX_DURATION_MS,
  RETRY_MS,
  decodeRateFor,
  measureDecoded,
  type AnalyzerDeps,
  type DecodedAudio
} from '../src/renderer/src/audio/analyzer'
import { dbToGain, measureLoudness, type LoudnessResult } from '../src/shared/loudness'
import type { LoudnessPending } from '../src/shared/types'

function sineAudio(rate: number, seconds: number, db: number, channels = 2): DecodedAudio {
  const x = new Float32Array(Math.round(rate * seconds))
  const amp = dbToGain(db)
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * 1000 * i) / rate)
  const data = Array.from({ length: channels }, () => x.slice())
  return {
    numberOfChannels: channels,
    sampleRate: rate,
    length: x.length,
    getChannelData: (c) => data[c]
  }
}

/** Pustaka palsu: pending = lagu yang belum disimpan, seperti query di main. */
function fakeLibrary(tracks: LoudnessPending[]): {
  deps: AnalyzerDeps
  saved: Map<number, LoudnessResult | null>
  decodeCalls: number[]
  decodeImpl: { fn: (p: LoudnessPending, rate: number) => Promise<DecodedAudio> }
} {
  const saved = new Map<number, LoudnessResult | null>()
  const decodeCalls: number[] = []
  const decodeImpl: { fn: (p: LoudnessPending, rate: number) => Promise<DecodedAudio> } = {
    fn: async () => sineAudio(8000, 2, -20)
  }
  const deps: AnalyzerDeps = {
    pending: async (limit) => tracks.filter((t) => !saved.has(t.id)).slice(0, limit),
    save: async (p, r) => {
      saved.set(p.id, r)
    },
    decode: (p, rate) => {
      decodeCalls.push(p.id)
      return decodeImpl.fn(p, rate)
    },
    sleep: async () => {},
    deadline: () => new Promise(() => {}), // bawaan: tidak pernah lewat batas waktu
    yieldNow: async () => {},
    now: () => 0
  }
  return { deps, saved, decodeCalls, decodeImpl }
}

const track = (id: number, durationMs: number | null = 180_000): LoudnessPending => ({
  id,
  fingerprint: `fp${id}`,
  durationMs
})

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('measureDecoded', () => {
  it('hasil per potongan sama dengan sekali ukur, dan memberi jeda ke event loop', async () => {
    const audio = sineAudio(44100, 5.3, -18)
    const whole = measureLoudness([audio.getChannelData(0), audio.getChannelData(1)], 44100)
    let clock = 0
    let yields = 0
    const r = await measureDecoded(
      audio,
      async () => {
        yields++
      },
      () => (clock += 10) // setiap potongan "memakan" 10 ms
    )
    expect(r.lufs).toBeCloseTo(whole.lufs!, 9)
    expect(r.peak).toBe(whole.peak)
    expect(yields).toBeGreaterThan(0)
  })
})

describe('decodeRateFor', () => {
  it('lagu biasa 44,1 kHz, lagu panjang 16 kHz, lebih dari 30 menit dilewati', () => {
    expect(decodeRateFor(240_000)).toBe(44100)
    expect(decodeRateFor(null)).toBe(44100)
    expect(decodeRateFor(15 * 60_000)).toBe(16000)
    expect(decodeRateFor(MAX_DURATION_MS + 1)).toBeNull()
  })
})

describe('LoudnessAnalyzer', () => {
  it('menganalisis semua lagu pending lalu berhenti; listener dipanggil per lagu', async () => {
    const tracks = Array.from({ length: 45 }, (_, i) => track(i + 1))
    const { deps, saved } = fakeLibrary(tracks)
    const a = new LoudnessAnalyzer(deps)
    const done: number[] = []
    a.onAnalyzed((id) => done.push(id))
    a.setEnabled(true, 1000)
    await vi.advanceTimersByTimeAsync(1000)
    await vi.waitFor(() => expect(a.isRunning).toBe(false))
    expect(saved.size).toBe(45)
    expect(Math.abs(saved.get(1)!.lufs! + 20)).toBeLessThan(0.2)
    expect(done).toEqual(tracks.map((t) => t.id))
  })

  it('gagal dekode → disimpan sebagai gagal (null), tidak diulang', async () => {
    const { deps, saved, decodeCalls, decodeImpl } = fakeLibrary([track(1), track(2)])
    decodeImpl.fn = async (p) => {
      if (p.id === 1) throw new Error('EncodingError')
      return sineAudio(8000, 2, -20)
    }
    const a = new LoudnessAnalyzer(deps)
    a.setEnabled(true, 0)
    await a.run()
    expect(saved.get(1)).toBeNull()
    expect(saved.get(2)?.lufs).not.toBeNull()
    expect(decodeCalls).toEqual([1, 2])
  })

  it('gagal mengambil file → tidak disimpan, dilewati sampai sesi berikutnya (tanpa loop)', async () => {
    const { deps, saved, decodeCalls, decodeImpl } = fakeLibrary([track(1), track(2)])
    decodeImpl.fn = async (p) => {
      if (p.id === 1) throw new FetchFailed('HTTP 404')
      return sineAudio(8000, 2, -20)
    }
    const a = new LoudnessAnalyzer(deps)
    a.setEnabled(true, 0)
    await a.run()
    await a.run()
    expect(saved.has(1)).toBe(false)
    expect(saved.has(2)).toBe(true)
    expect(decodeCalls).toEqual([1, 2])
  })

  it('lagu lebih dari 30 menit tidak didekode, langsung ditandai gagal', async () => {
    const { deps, saved, decodeCalls } = fakeLibrary([track(1, MAX_DURATION_MS + 60_000)])
    const a = new LoudnessAnalyzer(deps)
    a.setEnabled(true, 0)
    await a.run()
    expect(decodeCalls).toEqual([])
    expect(saved.get(1)).toBeNull()
  })

  it('dimatikan di tengah jalan → berhenti setelah lagu yang sedang diukur', async () => {
    const { deps, saved } = fakeLibrary([track(1), track(2), track(3)])
    const a = new LoudnessAnalyzer(deps)
    a.onAnalyzed(() => a.setEnabled(false))
    a.setEnabled(true, 0)
    await a.run()
    expect([...saved.keys()]).toEqual([1])
  })

  it('mati → kick dan run tidak melakukan apa-apa', async () => {
    const { deps, saved } = fakeLibrary([track(1)])
    const a = new LoudnessAnalyzer(deps)
    a.kick(0)
    await vi.advanceTimersByTimeAsync(10)
    await a.run()
    expect(saved.size).toBe(0)
  })

  it('kick berkali-kali saat sedang jalan tidak menjalankan dua putaran sekaligus', async () => {
    const { deps } = fakeLibrary([track(1), track(2)])
    let concurrent = 0
    let maxConcurrent = 0
    const pending = deps.pending
    deps.pending = async (limit) => {
      concurrent++
      maxConcurrent = Math.max(maxConcurrent, concurrent)
      await Promise.resolve()
      concurrent--
      return pending(limit)
    }
    const a = new LoudnessAnalyzer(deps)
    a.setEnabled(true, 0)
    const run = a.run()
    a.kick(0)
    a.kick(0)
    await vi.advanceTimersByTimeAsync(10)
    await run
    expect(maxConcurrent).toBe(1)
  })

  it('IPC gagal → putaran berhenti tanpa melempar, bisa jalan lagi nanti', async () => {
    const { deps, saved } = fakeLibrary([track(1)])
    const pending = deps.pending
    let fail = true
    deps.pending = async (limit) => {
      if (fail) throw new Error('IPC mati')
      return pending(limit)
    }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const a = new LoudnessAnalyzer(deps)
    a.setEnabled(true, 0)
    await a.run()
    expect(saved.size).toBe(0)
    fail = false
    await a.run()
    expect(saved.size).toBe(1)
    err.mockRestore()
  })

  it('lagu yang macet lewat batas waktu dilewati, lagu berikutnya tetap jalan', async () => {
    const { deps, saved, decodeImpl } = fakeLibrary([track(1), track(2)])
    decodeImpl.fn = (p) =>
      p.id === 1 ? new Promise(() => {}) : Promise.resolve(sineAudio(8000, 2, -20))
    let release!: () => void
    deps.deadline = () => new Promise<void>((r) => (release = r))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const a = new LoudnessAnalyzer(deps)
    a.setEnabled(true, 1e9)
    const run = a.run()
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    release() // batas waktu lagu 1 habis
    await run
    expect(saved.has(1)).toBe(false)
    expect(saved.has(2)).toBe(true)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    a.setEnabled(false)
  })

  it('gagal sementara dicoba lagi setelah RETRY_MS, paling banyak MAX_ATTEMPTS kali', async () => {
    const { deps, saved, decodeCalls, decodeImpl } = fakeLibrary([track(1)])
    let failures = 1
    decodeImpl.fn = async () => {
      if (failures-- > 0) throw new FetchFailed('HTTP 500')
      return sineAudio(8000, 2, -20)
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const a = new LoudnessAnalyzer(deps)
    a.setEnabled(true, 1e9)
    await a.run()
    expect(saved.has(1)).toBe(false)
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    await vi.waitFor(() => expect(saved.has(1)).toBe(true))
    expect(decodeCalls).toEqual([1, 1])

    // selalu gagal → berhenti setelah MAX_ATTEMPTS percobaan
    const b = fakeLibrary([track(7)])
    b.decodeImpl.fn = async () => {
      throw new FetchFailed('HTTP 500')
    }
    const c = new LoudnessAnalyzer(b.deps)
    c.setEnabled(true, 1e9)
    await c.run()
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) await vi.advanceTimersByTimeAsync(RETRY_MS + 10)
    expect(b.decodeCalls).toHaveLength(MAX_ATTEMPTS)
    warn.mockRestore()
    a.setEnabled(false)
    c.setEnabled(false)
  })
})
