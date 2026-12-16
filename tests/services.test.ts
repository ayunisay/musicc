import { describe, expect, it } from 'vitest'
import { AppError } from '../src/main/errors'
import { addFolder, listFolders, removeFolder } from '../src/main/services/library'
import { getTracks, listTracks } from '../src/main/services/tracks'
import { insertTrack, memoryDb } from './helpers'

const q = { offset: 0, limit: 50, sort: 'title', dir: 'asc' } as const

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

describe('tracks service', () => {
  it('DB kosong → items [] dan total 0', () => {
    expect(listTracks(memoryDb(), q)).toEqual({ items: [], total: 0 })
  })

  it.each([
    [{ ...q, limit: 0 }],
    [{ ...q, limit: 501 }],
    [{ ...q, offset: -1 }],
    [{ ...q, offset: 1.5 }],
    [{ ...q, sort: 'path; DROP TABLE tracks' }],
    [{ ...q, dir: 'up' }],
    [{ ...q, status: 'gone' }],
    [null],
    ['abc']
  ])('input tidak valid ditolak: %j', (input) => {
    expectCode(() => listTracks(memoryDb(), input), 'INVALID_INPUT')
  })

  it('mengurutkan, memfilter status, dan menghitung total', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    insertTrack(db, folder.id, { title: 'banana' })
    insertTrack(db, folder.id, { title: 'Apple' })
    insertTrack(db, folder.id, { title: 'cherry', status: 'missing' })

    expect(listTracks(db, q).items.map((t) => t.title)).toEqual(['Apple', 'banana', 'cherry'])
    expect(listTracks(db, { ...q, dir: 'desc' }).items.map((t) => t.title)).toEqual([
      'cherry',
      'banana',
      'Apple'
    ])

    const missing = listTracks(db, { ...q, status: 'missing' })
    expect(missing.total).toBe(1)
    expect(missing.items[0]).toMatchObject({
      title: 'cherry',
      status: 'missing',
      artistName: 'Unknown Artist'
    })

    const page = listTracks(db, { ...q, limit: 1, offset: 1 })
    expect(page.items.map((t) => t.title)).toEqual(['banana'])
    expect(page.total).toBe(3)
  })

  it('getMany mengikuti urutan ids dan melewati id yang tidak ada', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const a = insertTrack(db, folder.id, { title: 'A' })
    const b = insertTrack(db, folder.id, { title: 'B' })

    expect(getTracks(db, { ids: [b, 9999, a] }).map((t) => t.title)).toEqual(['B', 'A'])
    expect(getTracks(db, { ids: [] })).toEqual([])
    expectCode(() => getTracks(db, { ids: [0] }), 'INVALID_INPUT')
    expectCode(() => getTracks(db, { ids: 'x' }), 'INVALID_INPUT')
    expectCode(
      () => getTracks(db, { ids: Array.from({ length: 1001 }, (_, i) => i + 1) }),
      'INVALID_INPUT'
    )
  })
})

describe('library service', () => {
  it('addFolder idempoten', () => {
    const db = memoryDb()
    const first = addFolder(db, 'C:/music', 1)
    const again = addFolder(db, 'C:/music', 2)
    expect(again).toEqual(first)
    expect(listFolders(db)).toHaveLength(1)
  })

  it('removeFolder menghapus lagu-lagunya (cascade) dan mengembalikan id-nya', () => {
    const db = memoryDb()
    const keep = addFolder(db, 'C:/keep', 1)
    const drop = addFolder(db, 'C:/drop', 1)
    const kept = insertTrack(db, keep.id)
    const gone1 = insertTrack(db, drop.id)
    const gone2 = insertTrack(db, drop.id)

    expect(removeFolder(db, { folderId: drop.id }).removedTrackIds.sort()).toEqual(
      [gone1, gone2].sort()
    )
    expect(listTracks(db, q).items.map((t) => t.id)).toEqual([kept])
    expect(listFolders(db).map((f) => f.id)).toEqual([keep.id])
  })

  it('removeFolder untuk id yang tidak ada → NOT_FOUND', () => {
    expectCode(() => removeFolder(memoryDb(), { folderId: 42 }), 'NOT_FOUND')
    expectCode(() => removeFolder(memoryDb(), { folderId: 'x' }), 'INVALID_INPUT')
  })
})
