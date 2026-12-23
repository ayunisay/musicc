import { describe, expect, it } from 'vitest'
import type { DB } from '../src/main/db/connection'
import { AppError } from '../src/main/errors'
import { addFolder, folderPlaylistUsage, removeFolder } from '../src/main/services/library'
import { getTrackPath } from '../src/main/services/tracks'
import {
  addPlaylistTracks,
  createPlaylist,
  deletePlaylist,
  duplicatePlaylist,
  getPlaylist,
  listPlaylistTrackIds,
  listPlaylists,
  playlistNameKey,
  removePlaylistTracks,
  renamePlaylist,
  reorderPlaylist
} from '../src/main/services/playlists'
import { MAX_PLAYLIST_NAME, MAX_PLAYLIST_TRACKS } from '../src/shared/types'
import { insertTrack, memoryDb } from './helpers'

const expectCode = (fn: () => unknown, code: string): void => {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).code).toBe(code)
    return
  }
  throw new Error(`diharapkan AppError ${code}, tapi tidak ada error`)
}

const T0 = 1_000
const T1 = 2_000

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tipe fixture diinferensi
function fixture() {
  const db = memoryDb()
  const folder = addFolder(db, 'C:/music', 1)
  const t = Array.from({ length: 5 }, (_, i) =>
    insertTrack(db, folder.id, { title: `Lagu ${i}`, durationMs: 1000 * (i + 1) })
  )
  return { db, folder, t }
}

/** Id lagu urut posisi, sekaligus memastikan posisi selalu 0..n-1. */
function order(db: DB, playlistId: number): number[] {
  const rows = db
    .prepare(
      'SELECT track_id AS id, position FROM playlist_tracks WHERE playlist_id = ? ORDER BY position'
    )
    .all(playlistId) as { id: number; position: number }[]
  expect(rows.map((r) => r.position)).toEqual(rows.map((_, i) => i))
  return rows.map((r) => r.id)
}

function updatedAt(db: DB, playlistId: number): number {
  return db
    .prepare('SELECT updated_at FROM playlists WHERE id = ?')
    .pluck()
    .get(playlistId) as number
}

/** Membuat tulisan ke playlist_tracks gagal di tengah transaksi untuk lagu tertentu. */
function failOnTrack(db: DB, trackId: number): void {
  db.exec(`
    CREATE TEMP TRIGGER fail_ins BEFORE INSERT ON playlist_tracks WHEN NEW.track_id = ${trackId}
    BEGIN SELECT RAISE(ABORT, 'gagal buatan'); END;
    CREATE TEMP TRIGGER fail_upd BEFORE UPDATE ON playlist_tracks WHEN NEW.track_id = ${trackId}
    BEGIN SELECT RAISE(ABORT, 'gagal buatan'); END;
  `)
}

describe('playlist: create & list', () => {
  it('membuat playlist kosong dan berisi, nama dirapikan', () => {
    const { db, t } = fixture()
    const a = createPlaylist(db, { name: '  Lagu   Kerja ' }, T0)
    expect(a).toMatchObject({ name: 'Lagu Kerja', trackCount: 0, durationMs: 0, createdAt: T0 })
    const b = createPlaylist(db, { name: 'Gym', trackIds: [t[2], t[0]] }, T0)
    expect(b).toMatchObject({ trackCount: 2, durationMs: 4000 })
    expect(order(db, b.id)).toEqual([t[2], t[0]])
  })

  it('daftar urut nama tanpa beda huruf besar/kecil', () => {
    const { db } = fixture()
    for (const name of ['galau', 'Bahagia', 'Ceria']) createPlaylist(db, { name })
    expect(listPlaylists(db).map((p) => p.name)).toEqual(['Bahagia', 'Ceria', 'galau'])
  })

  it('nama bentrok (beda huruf besar/kecil/spasi) ditolak', () => {
    const { db } = fixture()
    createPlaylist(db, { name: 'Galau' })
    expectCode(() => createPlaylist(db, { name: ' GALAU ' }), 'INVALID_INPUT')
    expect(listPlaylists(db)).toHaveLength(1)
  })

  it('tanda baca tetap membedakan nama', () => {
    expect(playlistNameKey('Rock!')).not.toBe(playlistNameKey('Rock?'))
    expect(playlistNameKey('!!!')).not.toBe('')
    const { db } = fixture()
    createPlaylist(db, { name: 'Rock!' })
    expect(() => createPlaylist(db, { name: 'Rock?' })).not.toThrow()
  })

  it('validasi nama dan trackIds', () => {
    const { db } = fixture()
    for (const name of ['', '   ', 5, undefined, 'x'.repeat(MAX_PLAYLIST_NAME + 1)]) {
      expectCode(() => createPlaylist(db, { name }), 'INVALID_INPUT')
    }
    expect(() => createPlaylist(db, { name: 'x'.repeat(MAX_PLAYLIST_NAME) })).not.toThrow()
    expectCode(() => createPlaylist(db, { name: 'A', trackIds: [0] }), 'INVALID_INPUT')
    expectCode(() => createPlaylist(db, { name: 'A', trackIds: 'x' }), 'INVALID_INPUT')
    expectCode(() => createPlaylist(db, null), 'INVALID_INPUT')
  })

  it('create dengan lagu tak dikenal / dobel: dilewati', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: [t[1], 999, t[1], t[0]] })
    expect(order(db, p.id)).toEqual([t[1], t[0]])
  })
})

describe('playlist: get & ids', () => {
  it('get mengembalikan lagu urut posisi termasuk yang hilang; ids hanya yang bisa diputar', () => {
    const { db, folder, t } = fixture()
    const gone = insertTrack(db, folder.id, { status: 'missing' })
    const p = createPlaylist(db, { name: 'A', trackIds: [t[3], gone, t[1]] })
    const res = getPlaylist(db, { playlistId: p.id })
    expect(res.playlist.trackCount).toBe(3)
    expect(res.tracks.map((x) => x.id)).toEqual([t[3], gone, t[1]])
    expect(res.tracks[1].status).toBe('missing')
    expect(listPlaylistTrackIds(db, { playlistId: p.id })).toEqual([t[3], t[1]])
  })

  it('playlist tak dikenal → NOT_FOUND, id tak valid → INVALID_INPUT', () => {
    const { db } = fixture()
    expectCode(() => getPlaylist(db, { playlistId: 42 }), 'NOT_FOUND')
    expectCode(() => listPlaylistTrackIds(db, { playlistId: 42 }), 'NOT_FOUND')
    expectCode(() => getPlaylist(db, { playlistId: 'x' }), 'INVALID_INPUT')
  })
})

describe('playlist: rename, delete, duplicate', () => {
  it('rename memperbarui nama dan updated_at; boleh ganti huruf besar/kecil nama sendiri', () => {
    const { db } = fixture()
    const p = createPlaylist(db, { name: 'galau' }, T0)
    expect(renamePlaylist(db, { playlistId: p.id, name: 'Galau' }, T1)).toMatchObject({
      name: 'Galau',
      updatedAt: T1
    })
  })

  it('rename bentrok → INVALID_INPUT, tak dikenal → NOT_FOUND', () => {
    const { db } = fixture()
    createPlaylist(db, { name: 'A' })
    const b = createPlaylist(db, { name: 'B' })
    expectCode(() => renamePlaylist(db, { playlistId: b.id, name: 'a' }), 'INVALID_INPUT')
    expect(getPlaylist(db, { playlistId: b.id }).playlist.name).toBe('B')
    expectCode(() => renamePlaylist(db, { playlistId: 42, name: 'C' }), 'NOT_FOUND')
  })

  it('delete menghapus isi, lagu tetap ada', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: t })
    deletePlaylist(db, { playlistId: p.id })
    expect(listPlaylists(db)).toEqual([])
    expect(db.prepare('SELECT COUNT(*) FROM playlist_tracks').pluck().get()).toBe(0)
    expect(db.prepare('SELECT COUNT(*) FROM tracks').pluck().get()).toBe(5)
    expectCode(() => deletePlaylist(db, { playlistId: p.id }), 'NOT_FOUND')
  })

  it('duplicate menyalin isi + urutan dengan nama "(salinan)", "(salinan 2)"', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'Gym', trackIds: [t[4], t[0], t[2]] })
    const c1 = duplicatePlaylist(db, { playlistId: p.id }, T1)
    const c2 = duplicatePlaylist(db, { playlistId: p.id }, T1)
    expect([c1.name, c2.name]).toEqual(['Gym (salinan)', 'Gym (salinan 2)'])
    expect(c1).toMatchObject({ trackCount: 3, createdAt: T1 })
    expect(order(db, c2.id)).toEqual([t[4], t[0], t[2]])
    expectCode(() => duplicatePlaylist(db, { playlistId: 42 }), 'NOT_FOUND')
  })

  it('duplicate dari nama terpanjang tetap muat batas', () => {
    const { db } = fixture()
    const p = createPlaylist(db, { name: 'x'.repeat(MAX_PLAYLIST_NAME) })
    const c = duplicatePlaylist(db, { playlistId: p.id })
    expect(c.name.length).toBe(MAX_PLAYLIST_NAME)
    expect(c.name.endsWith(' (salinan)')).toBe(true)
  })
})

describe('playlist: addTracks', () => {
  it('menambah di akhir sesuai urutan; yang ada/dobel/tak dikenal dilewati', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: [t[0]] }, T0)
    expect(
      addPlaylistTracks(db, { playlistId: p.id, trackIds: [t[2], t[0], 999, t[1], t[2]] }, T1)
    ).toEqual({ added: 2, skipped: 3 })
    expect(order(db, p.id)).toEqual([t[0], t[2], t[1]])
    expect(updatedAt(db, p.id)).toBe(T1)
  })

  it('tidak ada yang ditambahkan → updated_at tidak berubah', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: [t[0]] }, T0)
    expect(addPlaylistTracks(db, { playlistId: p.id, trackIds: [t[0]] }, T1)).toEqual({
      added: 0,
      skipped: 1
    })
    expect(updatedAt(db, p.id)).toBe(T0)
  })

  it('gagal di tengah → tidak ada yang tersimpan', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: [t[0]] }, T0)
    failOnTrack(db, t[3])
    expect(() =>
      addPlaylistTracks(db, { playlistId: p.id, trackIds: [t[1], t[2], t[3]] }, T1)
    ).toThrow(/gagal buatan/)
    expect(order(db, p.id)).toEqual([t[0]])
    expect(updatedAt(db, p.id)).toBe(T0)
  })

  it(`melebihi ${MAX_PLAYLIST_TRACKS} lagu → INVALID_INPUT, tidak ada yang tersimpan`, () => {
    const { db, folder, t } = fixture()
    db.prepare(
      `WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < ?)
       INSERT INTO tracks (fingerprint, folder_id, path, file_name, file_size, file_mtime, title,
                           artist_id, status, added_at, updated_at)
       SELECT 'bulk-' || i, ?, 'C:/music/bulk-' || i, 'bulk-' || i, 1, 1, 'Bulk', 1, 'ok', 1, 1
       FROM c`
    ).run(MAX_PLAYLIST_TRACKS, folder.id)
    const bulk = db
      .prepare("SELECT id FROM tracks WHERE fingerprint LIKE 'bulk-%' ORDER BY id")
      .pluck()
      .all() as number[]
    const p = createPlaylist(db, { name: 'Besar', trackIds: bulk.slice(0, -1) })
    expectCode(
      () => addPlaylistTracks(db, { playlistId: p.id, trackIds: [t[0], t[1]] }),
      'INVALID_INPUT'
    )
    expect(getPlaylist(db, { playlistId: p.id }).playlist.trackCount).toBe(MAX_PLAYLIST_TRACKS - 1)
    expect(addPlaylistTracks(db, { playlistId: p.id, trackIds: [t[0]] }).added).toBe(1)
  })

  it('validasi input', () => {
    const { db, t } = fixture()
    expectCode(() => addPlaylistTracks(db, { playlistId: 42, trackIds: [t[0]] }), 'NOT_FOUND')
    const p = createPlaylist(db, { name: 'A' })
    expectCode(() => addPlaylistTracks(db, { playlistId: p.id, trackIds: [-1] }), 'INVALID_INPUT')
    expectCode(
      () =>
        addPlaylistTracks(db, {
          playlistId: p.id,
          trackIds: new Array(MAX_PLAYLIST_TRACKS + 1).fill(t[0])
        }),
      'INVALID_INPUT'
    )
  })
})

describe('playlist: removeTracks', () => {
  it('menghapus lalu merapatkan posisi; id yang tidak ada diabaikan', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: t }, T0)
    removePlaylistTracks(db, { playlistId: p.id, trackIds: [t[1], t[3], 999] }, T1)
    expect(order(db, p.id)).toEqual([t[0], t[2], t[4]])
    expect(updatedAt(db, p.id)).toBe(T1)
  })

  it('tidak ada yang terhapus → updated_at tidak berubah', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: [t[0]] }, T0)
    removePlaylistTracks(db, { playlistId: p.id, trackIds: [t[1]] }, T1)
    expect(updatedAt(db, p.id)).toBe(T0)
  })

  it('gagal di tengah (saat merapatkan) → tidak ada yang terhapus', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: t }, T0)
    failOnTrack(db, t[4])
    expect(() => removePlaylistTracks(db, { playlistId: p.id, trackIds: [t[1]] }, T1)).toThrow(
      /gagal buatan/
    )
    expect(order(db, p.id)).toEqual(t)
    expect(updatedAt(db, p.id)).toBe(T0)
  })
})

describe('playlist: reorder', () => {
  it('menulis ulang urutan', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: t }, T0)
    const next = [t[4], t[2], t[0], t[1], t[3]]
    reorderPlaylist(db, { playlistId: p.id, trackIds: next }, T1)
    expect(order(db, p.id)).toEqual(next)
    expect(updatedAt(db, p.id)).toBe(T1)
  })

  it('himpunan tidak sama persis → INVALID_INPUT, urutan tetap', () => {
    const { db, folder, t } = fixture()
    const other = insertTrack(db, folder.id)
    const p = createPlaylist(db, { name: 'A', trackIds: [t[0], t[1], t[2]] }, T0)
    for (const trackIds of [
      [t[0], t[1]], // kurang
      [t[0], t[1], t[2], t[3]], // lebih
      [t[0], t[1], t[1]], // dobel
      [t[0], t[1], other], // lagu lain
      [] // kosong
    ]) {
      expectCode(() => reorderPlaylist(db, { playlistId: p.id, trackIds }, T1), 'INVALID_INPUT')
    }
    expect(order(db, p.id)).toEqual([t[0], t[1], t[2]])
    expect(updatedAt(db, p.id)).toBe(T0)
  })

  it('playlist kosong: urutan kosong diterima', () => {
    const { db } = fixture()
    const p = createPlaylist(db, { name: 'A' })
    expect(() => reorderPlaylist(db, { playlistId: p.id, trackIds: [] })).not.toThrow()
  })

  it('gagal di tengah → urutan lama utuh', () => {
    const { db, t } = fixture()
    const p = createPlaylist(db, { name: 'A', trackIds: t }, T0)
    failOnTrack(db, t[3])
    expect(() => reorderPlaylist(db, { playlistId: p.id, trackIds: [...t].reverse() }, T1)).toThrow(
      /gagal buatan/
    )
    expect(order(db, p.id)).toEqual(t)
  })
})

describe('playlist: folder pustaka dihapus', () => {
  it('lagu folder itu hilang dari playlist, posisi dirapatkan, playlist terdampak dilaporkan', () => {
    const db = memoryDb()
    const a = addFolder(db, 'C:/a', 1)
    const b = addFolder(db, 'C:/b', 1)
    const [a1, a2] = [insertTrack(db, a.id), insertTrack(db, a.id)]
    const [b1, b2] = [insertTrack(db, b.id), insertTrack(db, b.id)]
    const mixed = createPlaylist(db, { name: 'Campur', trackIds: [b1, a1, b2, a2] }, T0)
    const onlyA = createPlaylist(db, { name: 'Hanya A', trackIds: [a1] }, T0)
    const onlyB = createPlaylist(db, { name: 'Hanya B', trackIds: [b2] }, T0)

    const res = removeFolder(db, { folderId: a.id }, T1)
    expect(res.changedPlaylistIds).toEqual([mixed.id, onlyA.id])
    expect(order(db, mixed.id)).toEqual([b1, b2])
    expect(order(db, onlyA.id)).toEqual([])
    expect(updatedAt(db, mixed.id)).toBe(T1)
    expect(updatedAt(db, onlyB.id)).toBe(T0)
  })
})

describe('peringatan hapus folder & path lagu', () => {
  it('folderPlaylistUsage menghitung lagu unik dan playlist', () => {
    const db = memoryDb()
    const a = addFolder(db, 'C:/a', 1)
    const b = addFolder(db, 'C:/b', 1)
    const [a1, a2, b1] = [insertTrack(db, a.id), insertTrack(db, a.id), insertTrack(db, b.id)]
    createPlaylist(db, { name: 'P1', trackIds: [a1, a2, b1] })
    createPlaylist(db, { name: 'P2', trackIds: [a1] })
    createPlaylist(db, { name: 'P3', trackIds: [b1] })
    expect(folderPlaylistUsage(db, { folderId: a.id })).toEqual({ tracks: 2, playlists: 2 })
    expect(folderPlaylistUsage(db, { folderId: 99 })).toEqual({ tracks: 0, playlists: 0 })
    expectCode(() => folderPlaylistUsage(db, { folderId: 0 }), 'INVALID_INPUT')
  })

  it('getTrackPath', () => {
    const { db, t } = fixture()
    expect(getTrackPath(db, { trackId: t[0] })).toMatch(/^C:\/music\/track-\d+\.mp3$/)
    expectCode(() => getTrackPath(db, { trackId: 999 }), 'NOT_FOUND')
  })
})
