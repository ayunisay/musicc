import type { DB } from '../db/connection'
import { AppError } from '../errors'
import { UNKNOWN_ARTIST_ID } from '../scanner/entities'
import type { Recap, RecapArtist, TrackRow } from '../../shared/types'
import { getTracks } from './tracks'
import { requireInt, requireRecord } from './validate'

// Riwayat putar & rekap (di luar roadmap) — docs/specs/rekap.md
// Disimpan per fingerprint, bukan id lagu: folder yang dihapus lalu ditambahkan lagi, file yang
// dipindah, atau tag yang diedit tidak menghilangkan riwayat.

const TOP_TRACKS = 10
const TOP_ARTISTS = 5
/** Batas waktu dengar satu putaran (sehari), penjaga dari nilai ngawur. */
const MAX_LISTENED_MS = 86_400_000

/** Lagu sudah cukup lama didengar → catat satu putaran. Mengembalikan id untuk plays:update. */
export function startPlay(db: DB, input: unknown, now = Date.now()): { playId: number } {
  const r = requireRecord(input, 'req')
  const trackId = requireInt(r.trackId, 'trackId', 1)
  const listenedMs = requireInt(r.listenedMs, 'listenedMs', 0, MAX_LISTENED_MS)
  const { changes, lastInsertRowid } = db
    .prepare(
      `INSERT INTO plays (fingerprint, title, artist, started_at, listened_ms)
       SELECT t.fingerprint, t.title, ar.name, ?, ?
       FROM tracks t JOIN artists ar ON ar.id = t.artist_id WHERE t.id = ?`
    )
    .run(now - listenedMs, listenedMs, trackId)
  if (changes === 0) throw new AppError('NOT_FOUND', `Lagu ${trackId} tidak ditemukan`)
  return { playId: Number(lastInsertRowid) }
}

/** Perbarui total waktu dengar satu putaran; tidak pernah berkurang. */
export function updatePlay(db: DB, input: unknown): void {
  const r = requireRecord(input, 'req')
  db.prepare('UPDATE plays SET listened_ms = MAX(listened_ms, ?) WHERE id = ?').run(
    requireInt(r.listenedMs, 'listenedMs', 0, MAX_LISTENED_MS),
    requireInt(r.playId, 'playId', 1)
  )
}

interface Grouped {
  plays: number
  listenedMs: number
  title: string
  artist: string
  trackId: number | null
  artistId: number | null
}

/** Rekap untuk rentang [from, to) dalam epoch ms; batas waktu lokal dihitung renderer. */
export function getRecap(db: DB, input: unknown): Recap {
  const r = requireRecord(input, 'req')
  const from = requireInt(r.from, 'from', 0)
  const to = requireInt(r.to, 'to', 0)
  if (to <= from) throw new AppError('INVALID_INPUT', 'to harus setelah from')

  // Judul & artis terbaru dari pustaka; lagu yang sudah tidak ada memakai catatan saat diputar.
  const rows = db
    .prepare(
      `WITH g AS (
         SELECT fingerprint, COUNT(*) AS plays, SUM(listened_ms) AS listenedMs, MAX(id) AS lastId
         FROM plays WHERE started_at >= ? AND started_at < ? GROUP BY fingerprint
       ), m AS (
         SELECT g.*, (SELECT t.id FROM tracks t WHERE t.fingerprint = g.fingerprint
                      ORDER BY t.status = 'missing', t.id LIMIT 1) AS trackId
         FROM g
       )
       SELECT m.plays, m.listenedMs, m.trackId, t.artist_id AS artistId,
              COALESCE(t.title, p.title) AS title, COALESCE(ar.name, p.artist) AS artist
       FROM m
       JOIN plays p ON p.id = m.lastId
       LEFT JOIN tracks t ON t.id = m.trackId
       LEFT JOIN artists ar ON ar.id = t.artist_id
       ORDER BY m.plays DESC, m.listenedMs DESC, m.lastId DESC`
    )
    .all(from, to) as Grouped[]

  const top = rows.slice(0, TOP_TRACKS)
  const known = new Map<number, TrackRow>(
    getTracks(db, { ids: top.flatMap((t) => t.trackId ?? []) }).map((t) => [t.id, t])
  )
  const hour = db
    .prepare(
      `SELECT CAST(strftime('%H', started_at / 1000, 'unixepoch', 'localtime') AS INTEGER) AS h
       FROM plays WHERE started_at >= ? AND started_at < ?
       GROUP BY h ORDER BY SUM(listened_ms) DESC, h LIMIT 1`
    )
    .pluck()
    .get(from, to) as number | undefined

  return {
    firstPlayedAt: db.prepare('SELECT MIN(started_at) FROM plays').pluck().get() as number | null,
    plays: rows.reduce((n, t) => n + t.plays, 0),
    listenedMs: rows.reduce((n, t) => n + t.listenedMs, 0),
    trackCount: rows.length,
    favoriteHour: hour ?? null,
    topTracks: top.map((t) => ({
      title: t.title,
      artist: t.artist,
      plays: t.plays,
      listenedMs: t.listenedMs,
      track: (t.trackId !== null && known.get(t.trackId)) || null
    })),
    topArtists: topArtists(db, rows)
  }
}

function topArtists(db: DB, rows: Grouped[]): RecapArtist[] {
  const unknown = db
    .prepare('SELECT name FROM artists WHERE id = ?')
    .pluck()
    .get(UNKNOWN_ARTIST_ID) as string
  const byName = new Map<string, RecapArtist>()
  for (const t of rows) {
    if (t.artist === unknown) continue // "tanpa artis" bukan artis favorit
    const a = byName.get(t.artist) ?? { name: t.artist, artistId: null, plays: 0, listenedMs: 0 }
    a.artistId ??= t.artistId
    a.plays += t.plays
    a.listenedMs += t.listenedMs
    byName.set(t.artist, a)
  }
  return [...byName.values()]
    .sort((a, b) => b.plays - a.plays || b.listenedMs - a.listenedMs)
    .slice(0, TOP_ARTISTS)
}
