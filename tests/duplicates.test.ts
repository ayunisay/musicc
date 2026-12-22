import { describe, expect, it } from 'vitest'
import type { DB } from '../src/main/db/connection'
import { AppError } from '../src/main/errors'
import {
  countDuplicates,
  dupTitleKey,
  forgetTrashed,
  ignoreDuplicates,
  listDuplicates,
  planTrash
} from '../src/main/services/duplicates'
import { listFavoriteIds, setFavorites } from '../src/main/services/favorites'
import { addFolder } from '../src/main/services/library'
import { createPlaylist, listPlaylistTrackIds } from '../src/main/services/playlists'
import { insertTrack, memoryDb } from './helpers'

function artist(db: DB, name: string): number {
  return Number(
    db.prepare('INSERT INTO artists (name, name_norm) VALUES (?, ?)').run(name, name.toLowerCase())
      .lastInsertRowid
  )
}

const set = (db: DB, id: number, cols: Record<string, unknown>): void => {
  for (const [k, v] of Object.entries(cols)) {
    db.prepare(`UPDATE tracks SET ${k} = ? WHERE id = ?`).run(v, id)
  }
}

function setup(): { db: DB; folderId: number; xh: number; other: number } {
  const db = memoryDb()
  const folderId = addFolder(db, 'C:/music', 1).id
  return { db, folderId, xh: artist(db, 'Xdinary Heroes'), other: artist(db, 'Band Lain') }
}

describe('kunci judul', () => {
  it('membuang embel-embel video, tanda baca, dan huruf besar', () => {
    expect(dupTitleKey('Voyager (Official Audio)')).toBe('voyager')
    expect(dupTitleKey('VOYAGER [MV]')).toBe('voyager')
    expect(dupTitleKey('Voyager 【Lyric Video】')).toBe('voyager')
    expect(dupTitleKey('FiRE (My Sweet Misery)')).toBe('fire my sweet misery')
    // versi lain tetap dibedakan
    expect(dupTitleKey('Voyager (Live)')).not.toBe(dupTitleKey('Voyager'))
  })
})

describe('deteksi lagu dobel', () => {
  it('file identik (fingerprint sama) → kelompok "identik"', () => {
    const { db, folderId, xh } = setup()
    const a = insertTrack(db, folderId, { title: 'Voyager', artistId: xh })
    const b = insertTrack(db, folderId, { title: 'voyager copy', artistId: xh })
    set(db, b, { fingerprint: 'fp-same' })
    set(db, a, { fingerprint: 'fp-same' })
    insertTrack(db, folderId, { title: 'Paranoid', artistId: xh })
    const groups = listDuplicates(db)
    expect(groups).toHaveLength(1)
    expect(groups[0].kind).toBe('exact')
    expect(groups[0].tracks.map((t) => t.id).sort()).toEqual([a, b])
    expect(countDuplicates(db)).toBe(1)
  })

  it('judul + artis sama, durasi selisih ≤ 3 dtk → "kemungkinan sama"', () => {
    const { db, folderId, xh, other } = setup()
    const a = insertTrack(db, folderId, { title: 'Voyager', artistId: xh, durationMs: 237_000 })
    const b = insertTrack(db, folderId, {
      title: 'Voyager (Official Audio)',
      artistId: xh,
      durationMs: 239_500
    })
    // terlalu beda durasinya
    insertTrack(db, folderId, { title: 'Voyager', artistId: xh, durationMs: 260_000 })
    // artis lain
    insertTrack(db, folderId, { title: 'Voyager', artistId: other, durationMs: 237_000 })
    const groups = listDuplicates(db)
    expect(groups).toHaveLength(1)
    expect(groups[0].kind).toBe('similar')
    expect(groups[0].tracks.map((t) => t.id)).toEqual([a, b])
  })

  it('artis tak dikenal dianggap cocok dengan artis mana pun', () => {
    const { db, folderId, xh } = setup()
    insertTrack(db, folderId, { title: 'KTM', artistId: xh, durationMs: 183_000 })
    insertTrack(db, folderId, { title: 'KTM', artistId: 1, durationMs: 183_500 })
    expect(countDuplicates(db)).toBe(1)
  })

  it('lagu yang hilang dari disk tidak ikut', () => {
    const { db, folderId, xh } = setup()
    insertTrack(db, folderId, { title: 'KTM', artistId: xh })
    insertTrack(db, folderId, { title: 'KTM', artistId: xh, status: 'missing' })
    expect(countDuplicates(db)).toBe(0)
  })

  it('menyarankan salinan dengan bitrate tertinggi, dan menampilkan pemakaiannya', () => {
    const { db, folderId, xh } = setup()
    const low = insertTrack(db, folderId, { title: 'Diamond', artistId: xh })
    const high = insertTrack(db, folderId, { title: 'Diamond', artistId: xh })
    set(db, low, { bitrate: 192_000, path: 'C:/music/a/diamond.mp3' })
    set(db, high, { bitrate: 320_000 })
    createPlaylist(db, { name: 'Gym', trackIds: [low] }, 1)
    setFavorites(db, { trackIds: [low], liked: true }, 1)
    const [g] = listDuplicates(db)
    const byId = new Map(g.tracks.map((t) => [t.id, t]))
    expect(byId.get(high)!.keep).toBe(true)
    expect(byId.get(low)!.keep).toBe(false)
    expect(byId.get(low)).toMatchObject({
      playlistCount: 1,
      liked: true,
      bitrate: 192_000,
      folder: 'C:/music/a'
    })
    expect(byId.get(high)).toMatchObject({ playlistCount: 0, liked: false })
  })
})

describe('"Bukan dobel"', () => {
  it('kelompok yang diabaikan tidak muncul lagi, tapi salinan baru tetap terdeteksi', () => {
    const { db, folderId, xh } = setup()
    const a = insertTrack(db, folderId, { title: 'Helium Balloon', artistId: xh })
    const b = insertTrack(db, folderId, { title: 'Helium Balloon', artistId: xh })
    expect(ignoreDuplicates(db, { trackIds: [a, b] }, 1)).toEqual({ ignored: 1 })
    expect(countDuplicates(db)).toBe(0)
    expect(ignoreDuplicates(db, { trackIds: [b, a] }, 2)).toEqual({ ignored: 0 })
    insertTrack(db, folderId, { title: 'Helium Balloon', artistId: xh })
    const [g] = listDuplicates(db)
    expect(g.tracks).toHaveLength(3)
  })

  it('menolak input yang salah', () => {
    const { db } = setup()
    expect(() => ignoreDuplicates(db, { trackIds: [1] })).toThrow(AppError)
    expect(() => ignoreDuplicates(db, { trackIds: 'x' })).toThrow(AppError)
  })
})

describe('buang salinan', () => {
  it('hanya boleh untuk dua lagu di kelompok dobel yang sama', () => {
    const { db, folderId, xh } = setup()
    const a = insertTrack(db, folderId, { title: 'No Matter', artistId: xh })
    const b = insertTrack(db, folderId, { title: 'No Matter', artistId: xh })
    const c = insertTrack(db, folderId, { title: 'Paranoid', artistId: xh })
    expect(planTrash(db, { trackId: a, keepId: b }).path).toMatch(/\.mp3$/)
    expect(() => planTrash(db, { trackId: a, keepId: c })).toThrow(AppError)
    expect(() => planTrash(db, { trackId: c, keepId: a })).toThrow(AppError)
    expect(() => planTrash(db, { trackId: a, keepId: a })).toThrow(AppError)
  })

  it('playlist dan ❤ pindah ke salinan yang disimpan, urutan tetap', () => {
    const { db, folderId, xh } = setup()
    const x = insertTrack(db, folderId, { title: 'Intro', artistId: xh })
    const dup = insertTrack(db, folderId, { title: 'KTM', artistId: xh })
    const keep = insertTrack(db, folderId, { title: 'KTM', artistId: xh })
    const y = insertTrack(db, folderId, { title: 'Outro', artistId: xh })
    const p1 = createPlaylist(db, { name: 'Satu', trackIds: [x, dup, y] }, 1)
    // playlist yang sudah berisi kedua salinan: salinan yang dibuang cukup dihapus
    const p2 = createPlaylist(db, { name: 'Dua', trackIds: [dup, x, keep] }, 1)
    const p3 = createPlaylist(db, { name: 'Tiga', trackIds: [y] }, 1)
    setFavorites(db, { trackIds: [dup], liked: true }, 1)

    const plan = planTrash(db, { trackId: dup, keepId: keep })
    const r = forgetTrashed(db, plan, 2)
    expect(r.changedPlaylistIds.sort()).toEqual([p1.id, p2.id].sort())
    expect(r.favoritesChanged).toBe(true)
    expect(listPlaylistTrackIds(db, { playlistId: p1.id })).toEqual([x, keep, y])
    expect(listPlaylistTrackIds(db, { playlistId: p2.id })).toEqual([x, keep])
    expect(listPlaylistTrackIds(db, { playlistId: p3.id })).toEqual([y])
    expect(listFavoriteIds(db, { playableOnly: false })).toEqual([keep])
    expect(db.prepare('SELECT COUNT(*) FROM tracks WHERE id = ?').pluck().get(dup)).toBe(0)
    expect(countDuplicates(db)).toBe(0)
  })

  it('lagu tanpa playlist/❤ cukup dihapus dari pustaka', () => {
    const { db, folderId, xh } = setup()
    const a = insertTrack(db, folderId, { title: 'KTM', artistId: xh })
    const b = insertTrack(db, folderId, { title: 'KTM', artistId: xh })
    expect(forgetTrashed(db, planTrash(db, { trackId: a, keepId: b }))).toEqual({
      changedPlaylistIds: [],
      favoritesChanged: false
    })
  })
})
