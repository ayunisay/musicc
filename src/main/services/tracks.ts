import type { DB } from '../db/connection'
import {
  TRACK_SORTS,
  type TrackListQuery,
  type TrackRow,
  type TrackStatus
} from '../../shared/types'
import { AppError } from '../errors'
import { requireInt, requireOneOf, requireRecord } from './validate'

const STATUSES: readonly TrackStatus[] = ['ok', 'missing', 'error']
const MAX_LIMIT = 500
const MAX_GET_MANY = 1000

export const SELECT_TRACK_ROW = /* sql */ `
  SELECT t.id, t.title, t.artist_id AS artistId, ar.name AS artistName,
         t.album_id AS albumId, al.title AS albumTitle, t.genre,
         t.track_no AS trackNo, t.disc_no AS discNo, t.year,
         t.duration_ms AS durationMs, t.file_name AS fileName, t.status,
         NULLIF(al.cover_path, '') AS coverKey
  FROM tracks t
  JOIN artists ar ON ar.id = t.artist_id
  LEFT JOIN albums al ON al.id = t.album_id
`

// Hanya nilai dari peta ini yang pernah masuk ke SQL (bukan string dari renderer).
const SORT_SQL: Record<TrackListQuery['sort'], string> = {
  title: 't.title COLLATE NOCASE',
  artist: 'ar.name_norm',
  addedAt: 't.added_at',
  duration: 't.duration_ms'
}

export function parseTrackListQuery(input: unknown): TrackListQuery {
  const r = requireRecord(input, 'query')
  return {
    offset: requireInt(r.offset, 'offset', 0),
    limit: requireInt(r.limit, 'limit', 1, MAX_LIMIT),
    sort: requireOneOf(r.sort, 'sort', TRACK_SORTS),
    dir: requireOneOf(r.dir, 'dir', ['asc', 'desc'] as const),
    status: r.status === undefined ? undefined : requireOneOf(r.status, 'status', STATUSES)
  }
}

export function listTracks(db: DB, input: unknown): { items: TrackRow[]; total: number } {
  const q = parseTrackListQuery(input)
  const status = q.status ?? null
  const dir = q.dir === 'asc' ? 'ASC' : 'DESC'

  const items = db
    .prepare(
      `${SELECT_TRACK_ROW}
       WHERE (@status IS NULL OR t.status = @status)
       ORDER BY ${SORT_SQL[q.sort]} ${dir}, t.id ASC
       LIMIT @limit OFFSET @offset`
    )
    .all({ status, limit: q.limit, offset: q.offset }) as TrackRow[]

  const { n } = db
    .prepare('SELECT COUNT(*) AS n FROM tracks t WHERE (@status IS NULL OR t.status = @status)')
    .get({ status }) as { n: number }

  return { items, total: n }
}

export function getTracks(db: DB, input: unknown): TrackRow[] {
  const r = requireRecord(input, 'req')
  if (!Array.isArray(r.ids)) throw new AppError('INVALID_INPUT', 'ids harus berupa array')
  if (r.ids.length > MAX_GET_MANY)
    throw new AppError('INVALID_INPUT', `ids maksimal ${MAX_GET_MANY}`)
  const ids = r.ids.map((id, i) => requireInt(id, `ids[${i}]`, 1))
  if (ids.length === 0) return []

  const rows = db
    .prepare(`${SELECT_TRACK_ROW} WHERE t.id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(ids)) as TrackRow[]

  const byId = new Map(rows.map((row) => [row.id, row]))
  return ids.flatMap((id) => byId.get(id) ?? [])
}

/** Id lagu yang bisa diputar (status ≠ missing), urutannya sama seperti listTracks. */
export function listTrackIds(db: DB, input: unknown): number[] {
  const r = requireRecord(input, 'req')
  const sort = requireOneOf(r.sort, 'sort', TRACK_SORTS)
  const dir = requireOneOf(r.dir, 'dir', ['asc', 'desc'] as const) === 'asc' ? 'ASC' : 'DESC'
  return db
    .prepare(
      `SELECT t.id FROM tracks t
       JOIN artists ar ON ar.id = t.artist_id
       LEFT JOIN albums al ON al.id = t.album_id
       WHERE t.status <> 'missing'
       ORDER BY ${SORT_SQL[sort]} ${dir}, t.id ASC`
    )
    .pluck()
    .all() as number[]
}

/** Path file lagu untuk "Buka di Explorer". */
export function getTrackPath(db: DB, input: unknown): string {
  const trackId = requireInt(requireRecord(input, 'req').trackId, 'trackId', 1)
  const path = db.prepare('SELECT path FROM tracks WHERE id = ?').pluck().get(trackId) as
    string | undefined
  if (path === undefined) throw new AppError('NOT_FOUND', `Lagu ${trackId} tidak ditemukan`)
  return path
}
