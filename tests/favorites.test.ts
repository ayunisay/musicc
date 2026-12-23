import { describe, expect, it } from 'vitest'
import { AppError } from '../src/main/errors'
import { MIGRATIONS } from '../src/main/db/migrations'
import { migrate } from '../src/main/db/migrate'
import Database from 'better-sqlite3'
import { addFolder, removeFolder } from '../src/main/services/library'
import { listFavoriteIds, listFavorites, setFavorites } from '../src/main/services/favorites'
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

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tipe fixture diinferensi
function fixture() {
  const db = memoryDb()
  const folder = addFolder(db, 'C:/music', 1)
  const t = Array.from({ length: 4 }, () => insertTrack(db, folder.id))
  return { db, folder, t }
}

const all = { playableOnly: false }

describe('favorit', () => {
  it('sukai → muncul, terbaru dulu; sukai lagi → tidak dobel', () => {
    const { db, t } = fixture()
    expect(setFavorites(db, { trackIds: [t[0]], liked: true }, 1000)).toEqual({ changed: 1 })
    expect(setFavorites(db, { trackIds: [t[2]], liked: true }, 2000)).toEqual({ changed: 1 })
    expect(setFavorites(db, { trackIds: [t[0]], liked: true }, 3000)).toEqual({ changed: 0 })
    expect(listFavoriteIds(db, all)).toEqual([t[2], t[0]])
    expect(listFavorites(db).map((x) => x.id)).toEqual([t[2], t[0]])
  })

  it('banyak sekaligus: urutan input dipertahankan (pertama = terbaru), id tak dikenal dilewati', () => {
    const { db, t } = fixture()
    expect(setFavorites(db, { trackIds: [t[1], 999, t[3], t[1]], liked: true }, 5000)).toEqual({
      changed: 2
    })
    expect(listFavoriteIds(db, all)).toEqual([t[1], t[3]])
  })

  it('batal sukai', () => {
    const { db, t } = fixture()
    setFavorites(db, { trackIds: [t[0], t[1]], liked: true })
    expect(setFavorites(db, { trackIds: [t[0], 999], liked: false })).toEqual({ changed: 1 })
    expect(listFavoriteIds(db, all)).toEqual([t[1]])
  })

  it('playableOnly melewati lagu yang filenya hilang', () => {
    const { db, folder, t } = fixture()
    const gone = insertTrack(db, folder.id, { status: 'missing' })
    setFavorites(db, { trackIds: [gone, t[0]], liked: true })
    expect(listFavoriteIds(db, { playableOnly: true })).toEqual([t[0]])
    expect(listFavoriteIds(db, all)).toEqual([gone, t[0]])
  })

  it('folder pustaka dihapus → lagunya hilang dari favorit', () => {
    const db = memoryDb()
    const a = addFolder(db, 'C:/a', 1)
    const b = addFolder(db, 'C:/b', 1)
    const [a1, b1] = [insertTrack(db, a.id), insertTrack(db, b.id)]
    setFavorites(db, { trackIds: [a1, b1], liked: true })
    removeFolder(db, { folderId: a.id })
    expect(listFavoriteIds(db, all)).toEqual([b1])
  })

  it('validasi input', () => {
    const { db } = fixture()
    expectCode(() => setFavorites(db, { trackIds: [1], liked: 'ya' }), 'INVALID_INPUT')
    expectCode(() => setFavorites(db, { trackIds: 'x', liked: true }), 'INVALID_INPUT')
    expectCode(() => setFavorites(db, { trackIds: [0], liked: true }), 'INVALID_INPUT')
    expectCode(() => listFavoriteIds(db, {}), 'INVALID_INPUT')
    expectCode(() => listFavoriteIds(db, null), 'INVALID_INPUT')
  })

  it('migrasi v2 → v3 menambah tabel favorites tanpa mengubah data lama', () => {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    migrate(db, MIGRATIONS.slice(0, 2))
    const folder = addFolder(db, 'C:/music', 1)
    const id = insertTrack(db, folder.id)
    expect(migrate(db)).toEqual({ from: 2, to: MIGRATIONS.length })
    setFavorites(db, { trackIds: [id], liked: true })
    expect(listFavoriteIds(db, all)).toEqual([id])
  })
})
