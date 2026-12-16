import type { DB } from '../db/connection'
import { normalize } from '../../shared/normalize'

export const UNKNOWN_ARTIST_ID = 1

/** Mencari atau membuat artis/album berdasarkan nama ternormalisasi, dengan cache per pemindaian. */
export class EntityResolver {
  private readonly artists = new Map<string, number>()
  private readonly albums = new Map<string, number>()
  private readonly selectArtist
  private readonly insertArtist
  private readonly selectAlbum
  private readonly insertAlbum

  constructor(db: DB) {
    this.selectArtist = db.prepare('SELECT id FROM artists WHERE name_norm = ?').pluck()
    this.insertArtist = db.prepare('INSERT INTO artists (name, name_norm) VALUES (?, ?)')
    this.selectAlbum = db
      .prepare('SELECT id FROM albums WHERE title_norm = ? AND album_artist_id = ?')
      .pluck()
    this.insertAlbum = db.prepare(
      'INSERT INTO albums (title, title_norm, album_artist_id, year) VALUES (?, ?, ?, ?)'
    )
  }

  artistId(name: string | null): number {
    if (!name) return UNKNOWN_ARTIST_ID
    const norm = normalize(name)
    if (!norm) return UNKNOWN_ARTIST_ID
    const cached = this.artists.get(norm)
    if (cached) return cached
    const id =
      (this.selectArtist.get(norm) as number | undefined) ??
      Number(this.insertArtist.run(name, norm).lastInsertRowid)
    this.artists.set(norm, id)
    return id
  }

  albumId(title: string | null, albumArtistId: number, year: number | null): number | null {
    if (!title) return null
    const norm = normalize(title)
    if (!norm) return null
    const key = `${albumArtistId}\u0000${norm}`
    const cached = this.albums.get(key)
    if (cached) return cached
    const id =
      (this.selectAlbum.get(norm, albumArtistId) as number | undefined) ??
      Number(this.insertAlbum.run(title, norm, albumArtistId, year).lastInsertRowid)
    this.albums.set(key, id)
    return id
  }
}

/** Menghapus album & artis yang tidak lagi dipakai lagu mana pun (artis sentinel tidak pernah dihapus). */
export function pruneOrphans(db: DB): { albums: number; artists: number } {
  const albums = db
    .prepare(
      'DELETE FROM albums WHERE id NOT IN (SELECT album_id FROM tracks WHERE album_id IS NOT NULL)'
    )
    .run().changes
  const artists = db
    .prepare(
      `DELETE FROM artists WHERE id <> ${UNKNOWN_ARTIST_ID}
         AND id NOT IN (SELECT artist_id FROM tracks)
         AND id NOT IN (SELECT album_artist_id FROM albums)`
    )
    .run().changes
  return { albums, artists }
}
