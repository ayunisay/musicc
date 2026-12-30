import { beforeEach, describe, expect, it } from 'vitest'
import type { DB } from '../src/main/db/connection'
import { AppError } from '../src/main/errors'
import { forgetTrashed } from '../src/main/services/duplicates'
import { getRecap, startPlay, updatePlay } from '../src/main/services/plays'
import { PlayTracker } from '../src/renderer/src/audio/playTracker'
import { insertTrack, memoryDb } from './helpers'

const T0 = new Date(2026, 5, 10, 21, 30).getTime()
const YEAR = { from: new Date(2026, 0, 1).getTime(), to: new Date(2027, 0, 1).getTime() }

describe('riwayat putar & rekap', () => {
  let db: DB
  let a: number
  let b: number
  const play = (trackId: number, times: number, ms = 60_000, at = T0): void => {
    for (let i = 0; i < times; i++) startPlay(db, { trackId, listenedMs: ms }, at + ms)
  }

  beforeEach(() => {
    db = memoryDb()
    db.prepare("INSERT INTO library_folders (id, path, added_at) VALUES (1, 'C:/music', 0)").run()
    db.prepare("INSERT INTO artists (id, name, name_norm) VALUES (2, 'Tulus', 'tulus')").run()
    a = insertTrack(db, 1, { title: 'A', artistId: 2 })
    b = insertTrack(db, 1, { title: 'B' })
  })

  it('kosong', () => {
    expect(getRecap(db, YEAR)).toEqual({
      firstPlayedAt: null,
      plays: 0,
      listenedMs: 0,
      trackCount: 0,
      favoriteHour: null,
      topTracks: [],
      topArtists: []
    })
  })

  it('mengurutkan lagu, menjumlah waktu, dan melewati "Unknown Artist" di daftar artis', () => {
    play(a, 1, 200_000)
    play(b, 3)
    const r = getRecap(db, YEAR)
    expect(r).toMatchObject({ plays: 4, listenedMs: 380_000, trackCount: 2, favoriteHour: 21 })
    expect(r.firstPlayedAt).toBe(T0)
    expect(r.topTracks.map((t) => [t.title, t.plays, t.track?.id])).toEqual([
      ['B', 3, b],
      ['A', 1, a]
    ])
    expect(r.topArtists).toEqual([{ name: 'Tulus', artistId: 2, plays: 1, listenedMs: 200_000 }])
  })

  it('rentang: awal termasuk, akhir tidak', () => {
    play(a, 1, 0, YEAR.from)
    play(a, 1, 0, YEAR.to)
    play(a, 1, 0, YEAR.from - 1)
    expect(getRecap(db, YEAR).plays).toBe(1)
  })

  it('riwayat tetap ada saat lagu keluar dari pustaka, dan tersambung lagi saat kembali', () => {
    play(a, 2)
    const row = db.prepare('SELECT * FROM tracks WHERE id = ?').get(a) as Record<string, unknown>
    db.prepare('DELETE FROM tracks WHERE id = ?').run(a)
    expect(getRecap(db, YEAR).topTracks[0]).toMatchObject({ title: 'A', plays: 2, track: null })
    const back = insertTrack(db, 1, { title: 'A (baru)', artistId: 2 })
    db.prepare('UPDATE tracks SET fingerprint = ? WHERE id = ?').run(row.fingerprint, back)
    const top = getRecap(db, YEAR).topTracks[0]
    expect([top.title, top.plays, top.track?.id]).toEqual(['A (baru)', 2, back])
  })

  it('file dobel yang identik dihitung sekali; buang dobel memindahkan riwayat', () => {
    const c = insertTrack(db, 1, { title: 'A', artistId: 2 })
    play(a, 2)
    play(c, 1)
    forgetTrashed(db, { trackId: c, keepId: a, path: '' })
    expect(getRecap(db, YEAR).topTracks.map((t) => [t.track?.id, t.plays])).toEqual([[a, 3]])

    const twin = insertTrack(db, 1, { title: 'A', artistId: 2 })
    db.prepare(
      'UPDATE tracks SET fingerprint = (SELECT fingerprint FROM tracks WHERE id = ?) WHERE id = ?'
    ).run(a, twin)
    expect(getRecap(db, YEAR)).toMatchObject({ plays: 3, trackCount: 1 })
  })

  it('updatePlay hanya menambah', () => {
    const { playId } = startPlay(db, { trackId: a, listenedMs: 30_000 }, T0)
    updatePlay(db, { playId, listenedMs: 90_000 })
    updatePlay(db, { playId, listenedMs: 10_000 })
    expect(getRecap(db, YEAR).listenedMs).toBe(90_000)
  })

  it('masukan tidak valid ditolak', () => {
    expect(() => startPlay(db, { trackId: 999, listenedMs: 1 })).toThrow(AppError)
    expect(() => startPlay(db, { trackId: a, listenedMs: -1 })).toThrow(AppError)
    expect(() => updatePlay(db, { playId: 'x', listenedMs: 1 })).toThrow(AppError)
    expect(() => getRecap(db, { from: 5, to: 5 })).toThrow(AppError)
  })
})

describe('PlayTracker', () => {
  let now: number
  let log: [string, number, number][]
  let t: PlayTracker
  const run = (trackId: number, seconds: number, duration = 200): void => {
    for (let i = 0; i <= seconds * 4; i++) {
      if (i > 0) now += 250
      t.observe({ state: 'playing', trackId, duration })
    }
  }
  const state = (s: 'loading' | 'ended' | 'paused', trackId = 1, duration = 200): void =>
    t.observe({ state: s, trackId, duration })

  beforeEach(() => {
    now = 0
    log = []
    let id = 0
    t = new PlayTracker({
      start: async (trackId, ms) => (log.push(['start', trackId, ms]), ++id),
      update: async (playId, ms) => void log.push(['update', playId, ms]),
      now: () => now
    })
  })

  it('di-skip sebelum 30 detik: tidak dicatat', () => {
    run(1, 29)
    state('loading', 2)
    expect(log).toEqual([])
  })

  it('dicatat di detik 30, lalu diperbarui berkala dan saat selesai', async () => {
    run(1, 50)
    state('ended')
    await Promise.resolve()
    expect(log).toEqual([
      ['start', 1, 30_000],
      ['update', 1, 45_000],
      ['update', 1, 50_000]
    ])
  })

  it('lagu pendek dicatat setelah separuhnya', () => {
    run(1, 6, 10)
    expect(log).toEqual([['start', 1, 5_000]])
  })

  it('jeda dan laptop tidur tidak dihitung', () => {
    run(1, 20)
    state('paused')
    now += 600_000
    run(1, 5)
    now += 3_600_000
    run(1, 4)
    expect(log).toEqual([])
    run(1, 1)
    expect(log).toEqual([['start', 1, 30_000]])
  })

  it('ulang satu lagu = putaran baru', () => {
    run(1, 40)
    state('ended')
    run(1, 40)
    expect(log.filter((l) => l[0] === 'start')).toHaveLength(2)
  })
})
