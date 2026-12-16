import { describe, expect, it } from 'vitest'
import { AppError } from '../src/main/errors'
import { loadQueue, saveQueue } from '../src/main/services/queue'
import { setSetting } from '../src/main/services/settings'
import { EMPTY_QUEUE, setQueue } from '../src/shared/queue'
import { memoryDb } from './helpers'

describe('penyimpanan antrean', () => {
  it('belum pernah disimpan → null', () => {
    expect(loadQueue(memoryDb())).toBeNull()
  })

  it('simpan lalu muat → sama persis; menyimpan lagi menimpa', () => {
    const db = memoryDb()
    const state = setQueue(EMPTY_QUEUE, [3, 1, 2], 1, { kind: 'library', label: 'Pustaka' }).state
    saveQueue(db, { version: 1, state, positionSec: 12.5 })
    expect(loadQueue(db)).toEqual({ version: 1, state, positionSec: 12.5 })

    saveQueue(db, { version: 1, state: { ...state, repeat: 'all' }, positionSec: 0 })
    expect(loadQueue(db)?.state.repeat).toBe('all')
  })

  it('input tidak valid ditolak dan tidak menimpa data lama', () => {
    const db = memoryDb()
    const state = setQueue(EMPTY_QUEUE, [1], 0, null).state
    saveQueue(db, { version: 1, state, positionSec: 0 })
    expect(() => saveQueue(db, { version: 1, state: { items: 'x' } })).toThrow(AppError)
    expect(loadQueue(db)?.state.items).toHaveLength(1)
  })

  it('nilai tersimpan yang rusak dianggap tidak ada', () => {
    const db = memoryDb()
    db.prepare("INSERT INTO settings (key, value) VALUES ('queue', '{rusak')").run()
    expect(loadQueue(db)).toBeNull()
    setSetting(db, 'queue', { version: 99 })
    expect(loadQueue(db)).toBeNull()
  })
})
