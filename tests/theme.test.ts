import { describe, expect, it } from 'vitest'
import { AppError } from '../src/main/errors'
import { setSetting } from '../src/main/services/settings'
import { getTheme, setTheme } from '../src/main/services/theme'
import { memoryDb } from './helpers'

describe('pengaturan tema', () => {
  it('bawaan: ikut sistem', () => {
    expect(getTheme(memoryDb())).toBe('system')
  })

  it('simpan lalu muat; menyimpan lagi menimpa', () => {
    const db = memoryDb()
    expect(setTheme(db, { theme: 'dark' })).toBe('dark')
    expect(getTheme(db)).toBe('dark')
    setTheme(db, { theme: 'system' })
    expect(getTheme(db)).toBe('system')
  })

  it('nilai tidak valid ditolak dan tidak menimpa pilihan lama', () => {
    const db = memoryDb()
    setTheme(db, { theme: 'light' })
    for (const bad of [{ theme: 'blue' }, { theme: 1 }, {}, null, 'dark']) {
      expect(() => setTheme(db, bad)).toThrow(AppError)
    }
    expect(getTheme(db)).toBe('light')
  })

  it('nilai tersimpan yang rusak dianggap ikut sistem', () => {
    const db = memoryDb()
    setSetting(db, 'theme', 'ungu')
    expect(getTheme(db)).toBe('system')
  })
})
