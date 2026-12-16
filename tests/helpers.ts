import { openDatabase, type DB } from '../src/main/db/connection'

export function memoryDb(): DB {
  return openDatabase(':memory:')
}

let seq = 0

/** Menyisipkan lagu fixture langsung ke DB (pemindai belum ada). */
export function insertTrack(
  db: DB,
  folderId: number,
  fields: Partial<{
    title: string
    artistId: number
    albumId: number | null
    status: 'ok' | 'missing' | 'error'
    durationMs: number
    addedAt: number
  }> = {}
): number {
  seq++
  const now = fields.addedAt ?? 1_700_000_000_000 + seq
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO tracks (fingerprint, folder_id, path, file_name, file_size, file_mtime, title,
                           artist_id, album_id, status, duration_ms, added_at, updated_at)
       VALUES (@fp, @folderId, @path, @fileName, 1000, @now, @title, @artistId, @albumId, @status, @durationMs, @now, @now)`
    )
    .run({
      fp: `fp-${seq}`,
      folderId,
      path: `C:/music/track-${seq}.mp3`,
      fileName: `track-${seq}.mp3`,
      now,
      title: fields.title ?? `Track ${seq}`,
      artistId: fields.artistId ?? 1,
      albumId: fields.albumId ?? null,
      status: fields.status ?? 'ok',
      durationMs: fields.durationMs ?? 180_000
    })
  return Number(lastInsertRowid)
}
