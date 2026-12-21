import type { DB } from '../db/connection'
import { MAX_FAVORITE_BATCH, type TrackRow } from '../../shared/types'
import { AppError } from '../errors'
import { SELECT_TRACK_ROW } from './tracks'
import { requireInt, requireRecord } from './validate'

// Favorit (di luar roadmap, 2026-12-21) — rasional: docs/specs/favorit.md
// Tabel sendiri, bukan playlist: tidak bisa diganti nama/dihapus, urut terbaru disukai dulu.

export function listFavoriteIds(db: DB, input: unknown): number[] {
  const playableOnly = requireRecord(input, 'req').playableOnly
  if (typeof playableOnly !== 'boolean') {
    throw new AppError('INVALID_INPUT', 'playableOnly harus boolean')
  }
  return db
    .prepare(
      `SELECT f.track_id FROM favorites f JOIN tracks t ON t.id = f.track_id
       WHERE (? = 0 OR t.status <> 'missing')
       ORDER BY f.added_at DESC, f.track_id DESC`
    )
    .pluck()
    .all(playableOnly ? 1 : 0) as number[]
}

export function listFavorites(db: DB): TrackRow[] {
  return db
    .prepare(
      `${SELECT_TRACK_ROW}
       JOIN favorites f ON f.track_id = t.id
       ORDER BY f.added_at DESC, f.track_id DESC`
    )
    .all() as TrackRow[]
}

export function setFavorites(db: DB, input: unknown, now = Date.now()): { changed: number } {
  const r = requireRecord(input, 'req')
  if (typeof r.liked !== 'boolean') throw new AppError('INVALID_INPUT', 'liked harus boolean')
  if (!Array.isArray(r.trackIds)) throw new AppError('INVALID_INPUT', 'trackIds harus berupa array')
  if (r.trackIds.length > MAX_FAVORITE_BATCH) {
    throw new AppError('INVALID_INPUT', `trackIds maksimal ${MAX_FAVORITE_BATCH}`)
  }
  const ids = JSON.stringify(r.trackIds.map((id, i) => requireInt(id, `trackIds[${i}]`, 1)))
  const { changes } = r.liked
    ? // Banyak lagu sekaligus: urutan input dipertahankan (yang pertama = terbaru).
      db
        .prepare(
          `INSERT INTO favorites (track_id, added_at)
           SELECT t.id, ? - j.key FROM json_each(?) j JOIN tracks t ON t.id = j.value
           WHERE true
           ON CONFLICT(track_id) DO NOTHING`
        )
        .run(now, ids)
    : db
        .prepare('DELETE FROM favorites WHERE track_id IN (SELECT value FROM json_each(?))')
        .run(ids)
  return { changed: changes }
}
