import type { DB } from '../db/connection'
import {
  MAX_PLAYLIST_NAME,
  MAX_PLAYLIST_TRACKS,
  type PlaylistRow,
  type TrackRow
} from '../../shared/types'
import { AppError } from '../errors'
import { SELECT_TRACK_ROW } from './tracks'
import { requireInt, requireRecord } from './validate'

// Playlist buatan pengguna (M2 tahap 2.2) — rasional: docs/specs/M2-playlist.md
// Aturan: satu lagu paling banyak sekali per playlist (PK), nama unik tanpa beda huruf besar/kecil,
// posisi selalu 0..n-1, semua tulisan atomik dan memperbarui updated_at.

const SELECT_PLAYLIST_ROW = /* sql */ `
  SELECT p.id, p.name,
         COUNT(t.id) AS trackCount, COALESCE(SUM(t.duration_ms), 0) AS durationMs,
         p.created_at AS createdAt, p.updated_at AS updatedAt
  FROM playlists p
  LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
  LEFT JOIN tracks t ON t.id = pt.track_id
`

/** Nama tampilan: spasi dirapikan. */
function cleanName(name: string): string {
  return name.replace(/\s+/gu, ' ').trim()
}

/**
 * Kunci keunikan nama. Sengaja lebih ringan dari normalize(): tanda baca tetap dihitung,
 * jadi "Rock!" dan "Rock?" boleh berdampingan, dan nama dari simbol saja tidak jadi kosong.
 */
export function playlistNameKey(name: string): string {
  return cleanName(name).normalize('NFKC').toLowerCase()
}

function requireName(v: unknown): string {
  if (typeof v !== 'string') throw new AppError('INVALID_INPUT', 'name harus berupa teks')
  const name = cleanName(v)
  if (name === '') throw new AppError('INVALID_INPUT', 'Nama playlist tidak boleh kosong')
  if ([...name].length > MAX_PLAYLIST_NAME) {
    throw new AppError('INVALID_INPUT', `Nama playlist maksimal ${MAX_PLAYLIST_NAME} karakter`)
  }
  return name
}

function requireTrackIds(v: unknown, name = 'trackIds'): number[] {
  if (!Array.isArray(v)) throw new AppError('INVALID_INPUT', `${name} harus berupa array`)
  if (v.length > MAX_PLAYLIST_TRACKS) {
    throw new AppError('INVALID_INPUT', `${name} maksimal ${MAX_PLAYLIST_TRACKS}`)
  }
  return v.map((id, i) => requireInt(id, `${name}[${i}]`, 1))
}

function nameTaken(db: DB, name: string, exceptId?: number): boolean {
  const row = db
    .prepare('SELECT id FROM playlists WHERE name_norm = ?')
    .get(playlistNameKey(name)) as { id: number } | undefined
  return row !== undefined && row.id !== exceptId
}

function assertNameFree(db: DB, name: string, exceptId?: number): void {
  if (nameTaken(db, name, exceptId)) {
    throw new AppError('INVALID_INPUT', `Playlist bernama "${name}" sudah ada`)
  }
}

/** Nama bebas pertama dari `base (suffix)`, `base (suffix 2)`, ...; dipotong agar muat batas. */
function freeName(db: DB, base: string, suffix: string): string {
  for (let n = 1; ; n++) {
    const tail = n === 1 ? ` (${suffix})` : ` (${suffix} ${n})`
    const room = MAX_PLAYLIST_NAME - [...tail].length
    const name = cleanName([...base].slice(0, room).join('')) + tail
    if (!nameTaken(db, name)) return name
  }
}

function requirePlaylist(db: DB, playlistId: number): PlaylistRow {
  const row = db.prepare(`${SELECT_PLAYLIST_ROW} WHERE p.id = ? GROUP BY p.id`).get(playlistId) as
    PlaylistRow | undefined
  if (!row) throw new AppError('NOT_FOUND', `Playlist ${playlistId} tidak ditemukan`)
  return row
}

function trackCount(db: DB, playlistId: number): number {
  return db
    .prepare('SELECT COUNT(*) FROM playlist_tracks WHERE playlist_id = ?')
    .pluck()
    .get(playlistId) as number
}

function touch(db: DB, playlistId: number, now: number): void {
  db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(now, playlistId)
}

/** Menambahkan di akhir sesuai urutan; yang sudah ada / dobel / tak dikenal dilewati. */
function appendTracks(
  db: DB,
  playlistId: number,
  trackIds: number[],
  now: number
): { added: number; skipped: number } {
  const existing = new Set(
    db
      .prepare('SELECT track_id FROM playlist_tracks WHERE playlist_id = ?')
      .pluck()
      .all(playlistId) as number[]
  )
  const known = new Set(
    db
      .prepare('SELECT id FROM tracks WHERE id IN (SELECT value FROM json_each(?))')
      .pluck()
      .all(JSON.stringify(trackIds)) as number[]
  )
  const fresh: number[] = []
  for (const id of trackIds) {
    if (known.has(id) && !existing.has(id)) {
      existing.add(id)
      fresh.push(id)
    }
  }
  if (existing.size > MAX_PLAYLIST_TRACKS) {
    throw new AppError('INVALID_INPUT', `Playlist maksimal berisi ${MAX_PLAYLIST_TRACKS} lagu`)
  }
  const start = existing.size - fresh.length
  const insert = db.prepare(
    'INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)'
  )
  fresh.forEach((id, i) => insert.run(playlistId, id, start + i, now))
  return { added: fresh.length, skipped: trackIds.length - fresh.length }
}

function insertPlaylist(db: DB, name: string, now: number): number {
  return Number(
    db
      .prepare(
        'INSERT INTO playlists (name, name_norm, created_at, updated_at) VALUES (?, ?, ?, ?)'
      )
      .run(name, playlistNameKey(name), now, now).lastInsertRowid
  )
}

export function listPlaylists(db: DB): PlaylistRow[] {
  return db
    .prepare(`${SELECT_PLAYLIST_ROW} GROUP BY p.id ORDER BY p.name_norm, p.id`)
    .all() as PlaylistRow[]
}

export function getPlaylist(db: DB, input: unknown): { playlist: PlaylistRow; tracks: TrackRow[] } {
  const playlistId = requireInt(requireRecord(input, 'req').playlistId, 'playlistId', 1)
  const playlist = requirePlaylist(db, playlistId)
  const tracks = db
    .prepare(
      `${SELECT_TRACK_ROW}
       JOIN playlist_tracks pt ON pt.track_id = t.id
       WHERE pt.playlist_id = ?
       ORDER BY pt.position`
    )
    .all(playlistId) as TrackRow[]
  return { playlist, tracks }
}

/** Id lagu yang bisa diputar (status ≠ missing), urut posisi. */
export function listPlaylistTrackIds(db: DB, input: unknown): number[] {
  const playlistId = requireInt(requireRecord(input, 'req').playlistId, 'playlistId', 1)
  requirePlaylist(db, playlistId)
  return db
    .prepare(
      `SELECT t.id FROM playlist_tracks pt
       JOIN tracks t ON t.id = pt.track_id
       WHERE pt.playlist_id = ? AND t.status <> 'missing'
       ORDER BY pt.position`
    )
    .pluck()
    .all(playlistId) as number[]
}

export function createPlaylist(db: DB, input: unknown, now = Date.now()): PlaylistRow {
  const r = requireRecord(input, 'req')
  const name = requireName(r.name)
  const trackIds = r.trackIds === undefined ? [] : requireTrackIds(r.trackIds)
  return db.transaction(() => {
    assertNameFree(db, name)
    const id = insertPlaylist(db, name, now)
    appendTracks(db, id, trackIds, now)
    return requirePlaylist(db, id)
  })()
}

export function renamePlaylist(db: DB, input: unknown, now = Date.now()): PlaylistRow {
  const r = requireRecord(input, 'req')
  const playlistId = requireInt(r.playlistId, 'playlistId', 1)
  const name = requireName(r.name)
  return db.transaction(() => {
    requirePlaylist(db, playlistId)
    assertNameFree(db, name, playlistId)
    db.prepare('UPDATE playlists SET name = ?, name_norm = ?, updated_at = ? WHERE id = ?').run(
      name,
      playlistNameKey(name),
      now,
      playlistId
    )
    return requirePlaylist(db, playlistId)
  })()
}

export function deletePlaylist(db: DB, input: unknown): void {
  const playlistId = requireInt(requireRecord(input, 'req').playlistId, 'playlistId', 1)
  const { changes } = db.prepare('DELETE FROM playlists WHERE id = ?').run(playlistId)
  if (changes === 0) throw new AppError('NOT_FOUND', `Playlist ${playlistId} tidak ditemukan`)
}

export function duplicatePlaylist(db: DB, input: unknown, now = Date.now()): PlaylistRow {
  const playlistId = requireInt(requireRecord(input, 'req').playlistId, 'playlistId', 1)
  return db.transaction(() => {
    const source = requirePlaylist(db, playlistId)
    const id = insertPlaylist(db, freeName(db, source.name, 'salinan'), now)
    db.prepare(
      `INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at)
       SELECT ?, track_id, position, ? FROM playlist_tracks WHERE playlist_id = ?`
    ).run(id, now, playlistId)
    return requirePlaylist(db, id)
  })()
}

export function addPlaylistTracks(
  db: DB,
  input: unknown,
  now = Date.now()
): { added: number; skipped: number } {
  const r = requireRecord(input, 'req')
  const playlistId = requireInt(r.playlistId, 'playlistId', 1)
  const trackIds = requireTrackIds(r.trackIds)
  return db.transaction(() => {
    requirePlaylist(db, playlistId)
    const res = appendTracks(db, playlistId, trackIds, now)
    if (res.added > 0) touch(db, playlistId, now)
    return res
  })()
}

/** Posisi dirapatkan lagi jadi 0..n-1 dengan urutan relatif tetap. */
function compactPositions(db: DB, playlistId: number): void {
  db.prepare(
    `UPDATE playlist_tracks AS pt SET position = r.rn - 1
     FROM (SELECT track_id, ROW_NUMBER() OVER (ORDER BY position) AS rn
           FROM playlist_tracks WHERE playlist_id = @id) AS r
     WHERE pt.playlist_id = @id AND pt.track_id = r.track_id`
  ).run({ id: playlistId })
}

/** Untuk lagu yang hilang lewat cascade (folder pustaka dihapus). Dipanggil di dalam transaksi. */
export function compactPlaylists(db: DB, playlistIds: number[], now: number): void {
  for (const id of playlistIds) {
    compactPositions(db, id)
    touch(db, id, now)
  }
}

/** Id yang tidak ada di playlist diabaikan. */
export function removePlaylistTracks(db: DB, input: unknown, now = Date.now()): void {
  const r = requireRecord(input, 'req')
  const playlistId = requireInt(r.playlistId, 'playlistId', 1)
  const trackIds = requireTrackIds(r.trackIds)
  db.transaction(() => {
    requirePlaylist(db, playlistId)
    const { changes } = db
      .prepare(
        'DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id IN (SELECT value FROM json_each(?))'
      )
      .run(playlistId, JSON.stringify(trackIds))
    if (changes > 0) {
      compactPositions(db, playlistId)
      touch(db, playlistId, now)
    }
  })()
}

/** `trackIds` = urutan lengkap baru; harus himpunan yang sama persis dengan isi playlist. */
export function reorderPlaylist(db: DB, input: unknown, now = Date.now()): void {
  const r = requireRecord(input, 'req')
  const playlistId = requireInt(r.playlistId, 'playlistId', 1)
  const trackIds = requireTrackIds(r.trackIds)
  db.transaction(() => {
    requirePlaylist(db, playlistId)
    const unique = new Set(trackIds)
    const { n } = db
      .prepare(
        `SELECT COUNT(*) AS n FROM playlist_tracks
         WHERE playlist_id = ? AND track_id IN (SELECT value FROM json_each(?))`
      )
      .get(playlistId, JSON.stringify([...unique])) as { n: number }
    if (
      unique.size !== trackIds.length ||
      n !== trackIds.length ||
      n !== trackCount(db, playlistId)
    ) {
      throw new AppError(
        'INVALID_INPUT',
        'Urutan baru harus berisi semua lagu playlist, masing-masing tepat sekali'
      )
    }
    db.prepare(
      `UPDATE playlist_tracks AS pt SET position = j.key
       FROM json_each(?) AS j
       WHERE pt.playlist_id = ? AND pt.track_id = j.value`
    ).run(JSON.stringify(trackIds), playlistId)
    touch(db, playlistId, now)
  })()
}
