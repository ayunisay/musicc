import { isAbsolute, relative, resolve } from 'path'
import type { DB } from '../db/connection'
import type { LibraryFolder } from '../../shared/types'
import { AppError } from '../errors'
import { pruneOrphans } from '../scanner/entities'
import { compactPlaylists } from './playlists'
import { requireInt, requireRecord } from './validate'

const SELECT_FOLDER = /* sql */ `
  SELECT id, path, added_at AS addedAt, last_scanned_at AS lastScannedAt FROM library_folders
`

export function listFolders(db: DB): LibraryFolder[] {
  return db.prepare(`${SELECT_FOLDER} ORDER BY path COLLATE NOCASE`).all() as LibraryFolder[]
}

/** true bila `child` sama dengan `parent` atau berada di dalamnya. */
function isSameOrInside(child: string, parent: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * Idempoten: folder yang sudah terdaftar dikembalikan apa adanya.
 * Folder yang tumpang-tindih (di dalam / berisi folder lain) ditolak, supaya satu file
 * tidak pernah tercatat di dua folder pustaka.
 */
export function addFolder(db: DB, folderPath: string, now = Date.now()): LibraryFolder {
  const path = resolve(folderPath)
  for (const f of listFolders(db)) {
    if (isSameOrInside(path, f.path) && isSameOrInside(f.path, path)) return f
    if (isSameOrInside(path, f.path) || isSameOrInside(f.path, path)) {
      throw new AppError(
        'INVALID_INPUT',
        `Folder tumpang-tindih dengan folder pustaka yang sudah ada: ${f.path}`
      )
    }
  }
  db.prepare(
    'INSERT INTO library_folders (path, added_at) VALUES (?, ?) ON CONFLICT(path) DO NOTHING'
  ).run(path, now)
  return db.prepare(`${SELECT_FOLDER} WHERE path = ?`).get(path) as LibraryFolder
}

/** Jumlah lagu dari folder ini yang ada di playlist, dan di berapa playlist. */
export function folderPlaylistUsage(db: DB, input: unknown): { tracks: number; playlists: number } {
  const folderId = requireInt(requireRecord(input, 'req').folderId, 'folderId', 1)
  return db
    .prepare(
      `SELECT COUNT(DISTINCT pt.track_id) AS tracks, COUNT(DISTINCT pt.playlist_id) AS playlists
       FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
       WHERE t.folder_id = ?`
    )
    .get(folderId) as { tracks: number; playlists: number }
}

/**
 * Menghapus folder beserta semua lagunya (ON DELETE CASCADE).
 * Lagu-lagu itu juga hilang dari playlist; posisi playlist yang terdampak dirapatkan lagi.
 * Mengembalikan id lagu yang ikut terhapus (event 'library:changed') dan playlist yang
 * isinya berubah (event 'playlist:changed').
 */
export function removeFolder(
  db: DB,
  input: unknown,
  now = Date.now()
): { removedTrackIds: number[]; changedPlaylistIds: number[] } {
  const folderId = requireInt(requireRecord(input, 'req').folderId, 'folderId', 1)

  return db.transaction(() => {
    const removedTrackIds = (
      db.prepare('SELECT id FROM tracks WHERE folder_id = ?').all(folderId) as { id: number }[]
    ).map((r) => r.id)
    const changedPlaylistIds = db
      .prepare(
        `SELECT DISTINCT pt.playlist_id FROM playlist_tracks pt
         JOIN tracks t ON t.id = pt.track_id WHERE t.folder_id = ? ORDER BY pt.playlist_id`
      )
      .pluck()
      .all(folderId) as number[]

    const { changes } = db.prepare('DELETE FROM library_folders WHERE id = ?').run(folderId)
    if (changes === 0) throw new AppError('NOT_FOUND', `Folder ${folderId} tidak ditemukan`)
    pruneOrphans(db)
    compactPlaylists(db, changedPlaylistIds, now)

    return { removedTrackIds, changedPlaylistIds }
  })()
}
