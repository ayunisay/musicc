import { describe, expect, it } from 'vitest'
import type { DB } from '../src/main/db/connection'
import { getAlbum, getArtist, listAlbums, listArtists } from '../src/main/services/albums'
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

describe('albums service', () => {
  it('listAlbums: hitungan, durasi, coverKey, dan sortir', () => {
    const f = fixture()
    const byTitle = listAlbums(f.db, { sort: 'title', dir: 'asc' })
    expect(byTitle.map((a) => a.title)).toEqual(['Awan', 'Kompilasi', 'Zebra'])
    const zebra = byTitle[2]
    expect(zebra).toMatchObject({
      id: f.alA,
      artistName: 'Ana',
      year: 2001,
      trackCount: 3,
      coverKey: '2-abcdef0123.jpg'
    })
    expect(zebra.durationMs).toBe(1000 + 2000 + 180_000)
    // '' (sudah dicek, tanpa cover) dan NULL (belum dicek) sama-sama → null
    expect(byTitle.map((a) => a.coverKey)).toEqual([null, null, '2-abcdef0123.jpg'])

    expect(listAlbums(f.db, { sort: 'artist', dir: 'asc' }).map((a) => a.artistName)).toEqual([
      'Ana',
      'Bima',
      'Various Artists'
    ])
    expect(listAlbums(f.db, { sort: 'year', dir: 'desc' })[0].year).toBe(2001)
  })

  it('getAlbum: lagu urut disc → track', () => {
    const f = fixture()
    const { album: a, tracks } = getAlbum(f.db, { albumId: f.alA })
    expect(a.title).toBe('Zebra')
    expect(tracks.map((t) => t.id)).toEqual([f.a1, f.a2, f.aDisc2])
  })

  it('validasi & NOT_FOUND', () => {
    const f = fixture()
    expect(() => listAlbums(f.db, { sort: 'x', dir: 'asc' })).toThrow(/sort/)
    expect(() => getAlbum(f.db, { albumId: 999 })).toThrow(/tidak ditemukan/)
    expect(() => getAlbum(f.db, { albumId: '1' })).toThrow(/albumId/)
    expect(() => getArtist(f.db, { artistId: 999 })).toThrow(/tidak ditemukan/)
  })
})

describe('artists service', () => {
  it('listArtists: hitungan, kompilasi ikut terhitung, Unknown Artist paling akhir', () => {
    const f = fixture()
    const list = listArtists(f.db)
    expect(list.map((a) => a.name)).toEqual(['Ana', 'Bima', 'Various Artists', 'Unknown Artist'])
    const bima = list.find((a) => a.id === f.bima)!
    expect(bima.trackCount).toBe(2)
    expect(bima.albumCount).toBe(2) // Awan + Kompilasi
    const ana = list.find((a) => a.id === f.ana)!
    expect(ana).toMatchObject({ coverAlbumId: f.alA, coverKey: '2-abcdef0123.jpg' })
    expect(bima.coverKey).toBeNull()
  })

  it('artis tanpa lagu & album tidak muncul', () => {
    const f = fixture()
    artist(f.db, 'Kosong')
    expect(listArtists(f.db).some((a) => a.name === 'Kosong')).toBe(false)
  })

  it('getArtist: album milik + kompilasi, lagu urut album', () => {
    const f = fixture()
    const r = getArtist(f.db, { artistId: f.bima })
    expect(r.artist.name).toBe('Bima')
    expect(r.albums.map((a) => a.title)).toEqual(['Awan', 'Kompilasi']) // tahun dulu, NULL terakhir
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
    for (const sort of ['title', 'artist', 'album', 'addedAt', 'duration'] as const) {
      for (const dir of ['asc', 'desc'] as const) {
        const list = listTracks(f.db, { offset: 0, limit: 500, sort, dir }).items.map((t) => t.id)
        expect(listTrackIds(f.db, { sort, dir })).toEqual(list)
      }
    }
  })
})
