import type { DB } from '../db/connection'
import type { ArtistRow, TrackRow } from '../../shared/types'
import { AppError } from '../errors'
import { UNKNOWN_ARTIST_ID } from '../scanner/entities'
import { SELECT_TRACK_ROW } from './tracks'
import { requireInt, requireRecord } from './validate'

// Artis untuk tampilan (tahap 0.7). Daftar dikembalikan utuh tanpa paging: jumlah artis jauh
// lebih kecil dari jumlah lagu. Tampilan album dihapus (2026-12-21, keputusan pengguna); tabel
// `albums` tetap dipakai di balik layar untuk cover lagu dan avatar artis.

// Album "milik" artis = album artist-nya dia, ATAU album yang memuat lagunya (mis. kompilasi).
// Hanya dipakai untuk memilih cover avatar artis.
const ARTIST_ALBUMS = /* sql */ `
  SELECT album_artist_id AS artistId, id AS albumId FROM albums
  UNION
  SELECT artist_id, album_id FROM tracks WHERE album_id IS NOT NULL
`

const SELECT_ARTIST_ROW = /* sql */ `
  SELECT ar.id, ar.name,
         COALESCE(tc.n, 0) AS trackCount,
         cv.albumId AS coverAlbumId,
         cv.coverKey
  FROM artists ar
  LEFT JOIN (SELECT artist_id, COUNT(*) AS n FROM tracks GROUP BY artist_id) tc
         ON tc.artist_id = ar.id
  LEFT JOIN (
    -- Kolom "bare" bersama MIN(): SQLite mengambilnya dari baris dengan nilai minimum.
    SELECT aa.artistId, MIN(al.id) AS albumId, al.cover_path AS coverKey
    FROM (${ARTIST_ALBUMS}) aa
    JOIN albums al ON al.id = aa.albumId
    WHERE al.cover_path <> ''
    GROUP BY aa.artistId
  ) cv ON cv.artistId = ar.id
`

/** Artis yang punya minimal satu lagu, urut nama; Unknown Artist paling akhir. */
export function listArtists(db: DB): ArtistRow[] {
  return db
    .prepare(
      `${SELECT_ARTIST_ROW}
       WHERE COALESCE(tc.n, 0) > 0
       ORDER BY ar.id = ${UNKNOWN_ARTIST_ID}, ar.name_norm, ar.id`
    )
    .all() as ArtistRow[]
}

/** Lagu artis, dikelompokkan per album (tanpa album di akhir), lalu disc → track → judul. */
export function getArtist(db: DB, input: unknown): { artist: ArtistRow; tracks: TrackRow[] } {
  const artistId = requireInt(requireRecord(input, 'req').artistId, 'artistId', 1)
  const artist = db.prepare(`${SELECT_ARTIST_ROW} WHERE ar.id = ?`).get(artistId) as
    ArtistRow | undefined
  if (!artist || artist.trackCount === 0) {
    throw new AppError('NOT_FOUND', `Artis ${artistId} tidak ditemukan`)
  }
  const tracks = db
    .prepare(
      `${SELECT_TRACK_ROW} WHERE t.artist_id = ?
       ORDER BY al.title_norm IS NULL, al.title_norm,
                t.disc_no IS NULL, t.disc_no, t.track_no IS NULL, t.track_no,
                t.title COLLATE NOCASE, t.id`
    )
    .all(artistId) as TrackRow[]
  return { artist, tracks }
}
