import { resolve } from 'path'
import type { DB } from '../db/connection'
import type { LibraryFolder } from '../../shared/types'
import { AppError } from '../errors'
import { requireInt, requireRecord } from './validate'

const SELECT_FOLDER = /* sql */ `
  SELECT id, path, added_at AS addedAt, last_scanned_at AS lastScannedAt FROM library_folders
`

export function listFolders(db: DB): LibraryFolder[] {
  return db.prepare(`${SELECT_FOLDER} ORDER BY path COLLATE NOCASE`).all() as LibraryFolder[]
}

/** Idempoten: folder yang sudah terdaftar dikembalikan apa adanya. */
export function addFolder(db: DB, folderPath: string, now = Date.now()): LibraryFolder {
  const path = resolve(folderPath)
  db.prepare(
    'INSERT INTO library_folders (path, added_at) VALUES (?, ?) ON CONFLICT(path) DO NOTHING'
  ).run(path, now)
  return db.prepare(`${SELECT_FOLDER} WHERE path = ?`).get(path) as LibraryFolder
}

/**
 * Menghapus folder beserta semua lagunya (ON DELETE CASCADE).
 * Mengembalikan id lagu yang ikut terhapus, untuk event 'library:changed'.
 */
export function removeFolder(db: DB, input: unknown): { removedTrackIds: number[] } {
  const folderId = requireInt(requireRecord(input, 'req').folderId, 'folderId', 1)

  return db.transaction(() => {
    const removedTrackIds = (
      db.prepare('SELECT id FROM tracks WHERE folder_id = ?').all(folderId) as { id: number }[]
    ).map((r) => r.id)

    const { changes } = db.prepare('DELETE FROM library_folders WHERE id = ?').run(folderId)
    if (changes === 0) throw new AppError('NOT_FOUND', `Folder ${folderId} tidak ditemukan`)

    return { removedTrackIds }
  })()
}
