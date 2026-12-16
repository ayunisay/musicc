import type { DB } from '../db/connection'
import {
  ALBUM_SORTS,
  type AlbumRow,
  type AlbumSort,
  type ArtistRow,
  type TrackRow
} from '../../shared/types'
import { AppError } from '../errors'
import { UNKNOWN_ARTIST_ID } from '../scanner/entities'
import { SELECT_TRACK_ROW } from './tracks'
import { requireInt, requireOneOf, requireRecord } from './validate'

// Album & artis untuk tampilan (tahap 0.7). Semua daftar dikembalikan utuh tanpa paging:
// jumlah album/artis jauh lebih kecil dari jumlah lagu (ribuan, bukan puluhan ribu).

const SELECT_ALBUM_ROW = /* sql */ `
  SELECT al.id, al.title, al.album_artist_id AS artistId, ar.name AS artistName, al.year,
         COUNT(t.id) AS trackCount, COALESCE(SUM(t.duration_ms), 0) AS durationMs,
         NULLIF(al.cover_path, '') AS coverKey
  FROM albums al
  JOIN artists ar ON ar.id = al.album_artist_id
  LEFT JOIN tracks t ON t.album_id = al.id
`

// Hanya nilai dari peta ini yang pernah masuk ke SQL.
const ALBUM_SORT_SQL: Record<AlbumSort, string> = {
  title: 'al.title_norm',
  artist: 'ar.name_norm',
  year: 'al.year'
}

export function listAlbums(db: DB, input: unknown): AlbumRow[] {
  const r = requireRecord(input, 'req')
  const sort = requireOneOf(r.sort, 'sort', ALBUM_SORTS)
  const dir = requireOneOf(r.dir, 'dir', ['asc', 'desc'] as const) === 'asc' ? 'ASC' : 'DESC'
  return db
    .prepare(
      `${SELECT_ALBUM_ROW}
       GROUP BY al.id
       ORDER BY ${ALBUM_SORT_SQL[sort]} ${dir}, al.title_norm ASC, al.id ASC`
    )
    .all() as AlbumRow[]
}

const ALBUM_TRACK_ORDER =
  'ORDER BY t.disc_no IS NULL, t.disc_no, t.track_no IS NULL, t.track_no, t.title COLLATE NOCASE, t.id'

export function getAlbum(db: DB, input: unknown): { album: AlbumRow; tracks: TrackRow[] } {
  const albumId = requireInt(requireRecord(input, 'req').albumId, 'albumId', 1)
  const album = db.prepare(`${SELECT_ALBUM_ROW} WHERE al.id = ? GROUP BY al.id`).get(albumId) as
    AlbumRow | undefined
  if (!album) throw new AppError('NOT_FOUND', `Album ${albumId} tidak ditemukan`)
  const tracks = db
    .prepare(`${SELECT_TRACK_ROW} WHERE t.album_id = ? ${ALBUM_TRACK_ORDER}`)
    .all(albumId) as TrackRow[]
  return { album, tracks }
}

// Album "milik" artis = album artist-nya dia, ATAU album yang memuat lagunya (mis. kompilasi).
const ARTIST_ALBUMS = /* sql */ `
  SELECT album_artist_id AS artistId, id AS albumId FROM albums
  UNION
  SELECT artist_id, album_id FROM tracks WHERE album_id IS NOT NULL
`

const SELECT_ARTIST_ROW = /* sql */ `
  SELECT ar.id, ar.name,
         COALESCE(tc.n, 0) AS trackCount,
         COALESCE(ac.n, 0) AS albumCount,
         cv.albumId AS coverAlbumId,
         cv.coverKey
  FROM artists ar
  LEFT JOIN (SELECT artist_id, COUNT(*) AS n FROM tracks GROUP BY artist_id) tc
         ON tc.artist_id = ar.id
  LEFT JOIN (SELECT artistId, COUNT(*) AS n FROM (${ARTIST_ALBUMS}) GROUP BY artistId) ac
         ON ac.artistId = ar.id
  LEFT JOIN (
    -- Kolom "bare" bersama MIN(): SQLite mengambilnya dari baris dengan nilai minimum.
    SELECT aa.artistId, MIN(al.id) AS albumId, al.cover_path AS coverKey
    FROM (${ARTIST_ALBUMS}) aa
    JOIN albums al ON al.id = aa.albumId
    WHERE al.cover_path <> ''
    GROUP BY aa.artistId
  ) cv ON cv.artistId = ar.id
`

export function listArtists(db: DB): ArtistRow[] {
  return db
    .prepare(
      `${SELECT_ARTIST_ROW}
       WHERE COALESCE(tc.n, 0) > 0 OR COALESCE(ac.n, 0) > 0
       ORDER BY ar.id = ${UNKNOWN_ARTIST_ID}, ar.name_norm, ar.id`
    )
    .all() as ArtistRow[]
}

export function getArtist(
  db: DB,
  input: unknown
): { artist: ArtistRow; albums: AlbumRow[]; tracks: TrackRow[] } {
  const artistId = requireInt(requireRecord(input, 'req').artistId, 'artistId', 1)
  const artist = db.prepare(`${SELECT_ARTIST_ROW} WHERE ar.id = ?`).get(artistId) as
    ArtistRow | undefined
  if (!artist || (artist.trackCount === 0 && artist.albumCount === 0)) {
    throw new AppError('NOT_FOUND', `Artis ${artistId} tidak ditemukan`)
  }
  const albums = db
    .prepare(
      `${SELECT_ALBUM_ROW}
       WHERE al.id IN (SELECT albumId FROM (${ARTIST_ALBUMS}) WHERE artistId = ?)
       GROUP BY al.id
       ORDER BY al.year IS NULL, al.year DESC, al.title_norm, al.id`
    )
    .all(artistId) as AlbumRow[]
  const tracks = db
    .prepare(
      `${SELECT_TRACK_ROW} WHERE t.artist_id = ?
       ORDER BY al.title_norm IS NULL, al.title_norm, ${ALBUM_TRACK_ORDER.slice('ORDER BY '.length)}`
    )
    .all(artistId) as TrackRow[]
  return { artist, albums, tracks }
}
