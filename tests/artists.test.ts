import { describe, expect, it } from 'vitest'
import type { DB } from '../src/main/db/connection'
import { getArtist, listArtists } from '../src/main/services/artists'
import { addFolder } from '../src/main/services/library'
import { listTrackIds, listTracks } from '../src/main/services/tracks'
import { insertTrack, memoryDb } from './helpers'

function artist(db: DB, name: string): number {
  return Number(
    db.prepare('INSERT INTO artists (name, name_norm) VALUES (?, ?)').run(name, name.toLowerCase())
      .lastInsertRowid
  )
}

function album(
  db: DB,
  title: string,
  artistId: number,
  year: number | null,
  cover: string | null = null
): number {
  return Number(
    db
      .prepare(
        'INSERT INTO albums (title, title_norm, album_artist_id, year, cover_path) VALUES (?, ?, ?, ?, ?)'
      )
      .run(title, title.toLowerCase(), artistId, year, cover).lastInsertRowid
  )
}

function setTrackNo(db: DB, id: number, disc: number | null, track: number | null): void {
  db.prepare('UPDATE tracks SET disc_no = ?, track_no = ? WHERE id = ?').run(disc, track, id)
}

/** Dua artis + kompilasi "Various Artists" yang memuat lagu Bima. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tipe fixture diinferensi
function fixture() {
  const db = memoryDb()
  const folder = addFolder(db, 'C:/music', 1)
  const ana = artist(db, 'Ana')
  const bima = artist(db, 'Bima')
  const va = artist(db, 'Various Artists')
  const alA = album(db, 'Zebra', ana, 2001, '2-abcdef0123.jpg')
  const alB = album(db, 'Awan', bima, 1999)
  const alVa = album(db, 'Kompilasi', va, null, '')

  const a2 = insertTrack(db, folder.id, {
    title: 'A dua',
    artistId: ana,
    albumId: alA,
    durationMs: 1000
  })
  const a1 = insertTrack(db, folder.id, {
    title: 'A satu',
    artistId: ana,
    albumId: alA,
    durationMs: 2000
  })
  const aDisc2 = insertTrack(db, folder.id, { title: 'A disc 2', artistId: ana, albumId: alA })
  setTrackNo(db, a1, 1, 1)
  setTrackNo(db, a2, 1, 2)
  setTrackNo(db, aDisc2, 2, 1)
  const b1 = insertTrack(db, folder.id, { title: 'B satu', artistId: bima, albumId: alB })
  const bVa = insertTrack(db, folder.id, { title: 'B di kompilasi', artistId: bima, albumId: alVa })
  const loose = insertTrack(db, folder.id, { title: 'Tanpa album' }) // Unknown Artist, tanpa album
  return { db, ana, bima, va, alA, alB, alVa, a1, a2, aDisc2, b1, bVa, loose }
}

describe('artists service', () => {
  it('listArtists: hitungan, kompilasi ikut terhitung, Unknown Artist paling akhir', () => {
    const f = fixture()
    const list = listArtists(f.db)
    // Various Artists hanya album artist (tanpa lagu sendiri) → tidak muncul
    expect(list.map((a) => a.name)).toEqual(['Ana', 'Bima', 'Unknown Artist'])
    const bima = list.find((a) => a.id === f.bima)!
    expect(bima.trackCount).toBe(2)
    const ana = list.find((a) => a.id === f.ana)!
    expect(ana).toMatchObject({ coverAlbumId: f.alA, coverKey: '2-abcdef0123.jpg' })
    expect(bima.coverKey).toBeNull()
  })

  it('artis tanpa lagu tidak muncul / tidak bisa dibuka', () => {
    const f = fixture()
    artist(f.db, 'Kosong')
    expect(listArtists(f.db).some((a) => a.name === 'Kosong')).toBe(false)
    expect(() => getArtist(f.db, { artistId: f.va })).toThrow(/tidak ditemukan/)
    expect(() => getArtist(f.db, { artistId: 999 })).toThrow(/tidak ditemukan/)
    expect(() => getArtist(f.db, { artistId: '1' })).toThrow(/artistId/)
  })

  it('getArtist: lagu urut album', () => {
    const f = fixture()
    const r = getArtist(f.db, { artistId: f.bima })
    expect(r.artist.name).toBe('Bima')
    expect(r.tracks.map((t) => t.id)).toEqual([f.b1, f.bVa])
  })
})

describe('tracks:ids', () => {
  it('melewati lagu yang filenya hilang', () => {
    const f = fixture()
    f.db.prepare("UPDATE tracks SET status = 'missing' WHERE id = ?").run(f.b1)
    expect(listTrackIds(f.db, { sort: 'title', dir: 'asc' })).not.toContain(f.b1)
  })

  it('urutannya sama dengan tracks:list', () => {
    const f = fixture()
    for (const sort of ['title', 'artist', 'addedAt', 'duration'] as const) {
      for (const dir of ['asc', 'desc'] as const) {
        const list = listTracks(f.db, { offset: 0, limit: 500, sort, dir }).items.map((t) => t.id)
        expect(listTrackIds(f.db, { sort, dir })).toEqual(list)
      }
    }
  })
})
