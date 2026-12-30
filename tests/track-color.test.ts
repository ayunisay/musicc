import { describe, expect, it } from 'vitest'
import { AppError } from '../src/main/errors'
import { getTrackColor, setTrackColor } from '../src/main/services/theme'
import { hueFromPixels, hueFromText, nearestHue } from '../src/shared/trackColor'
import { memoryDb } from './helpers'

const fill = (rgba: number[], n: number): number[] => Array.from({ length: n }, () => rgba).flat()

describe('rona dari judul + artis', () => {
  it('tetap untuk lagu yang sama, tanpa peduli kapital/tanda baca', () => {
    expect(hueFromText('Hati-Hati', 'Tulus')).toBe(hueFromText('hati hati', 'TULUS'))
  })

  it('selalu 0–359, termasuk teks kosong', () => {
    for (const t of ['', 'a', '夜に駆ける', 'x'.repeat(5000)]) {
      const h = hueFromText(t, '')
      expect(Number.isInteger(h) && h >= 0 && h < 360).toBe(true)
    }
  })

  it('judul yang mirip tersebar ke seluruh lingkaran warna', () => {
    const sectors = new Set<number>()
    for (let i = 0; i < 200; i++) sectors.add(Math.floor(hueFromText(`Lagu ${i}`, 'Artis') / 30))
    expect(sectors.size).toBe(12)
  })
})

describe('rona dari cover', () => {
  it('mengenali warna utama (rona OKLCH)', () => {
    expect(hueFromPixels(fill([255, 0, 0, 255], 10))).toBe(29)
    expect(hueFromPixels(fill([0, 0, 255, 255], 10))).toBe(264)
  })

  it('memilih warna dominan, mengabaikan abu-abu dan piksel transparan', () => {
    const px = [
      ...fill([128, 128, 128, 255], 20),
      ...fill([0, 0, 255, 255], 10),
      ...fill([255, 0, 0, 255], 3),
      ...fill([255, 0, 0, 0], 100)
    ]
    expect(hueFromPixels(px)).toBe(264)
  })

  it('null untuk gambar hitam-putih atau kosong', () => {
    expect(hueFromPixels(fill([40, 40, 40, 255], 10))).toBeNull()
    expect(hueFromPixels([])).toBeNull()
  })
})

it('nearestHue mengambil arah terpendek', () => {
  expect(nearestHue(350, 10)).toBe(370)
  expect(nearestHue(10, 350)).toBe(-10)
  expect(nearestHue(730, 20)).toBe(740)
})

describe('pengaturan warna ikut lagu', () => {
  it('bawaan aktif, bisa dimatikan', () => {
    const db = memoryDb()
    expect(getTrackColor(db)).toBe(true)
    expect(setTrackColor(db, { enabled: false })).toBe(false)
    expect(getTrackColor(db)).toBe(false)
  })

  it('masukan tidak valid ditolak', () => {
    const db = memoryDb()
    for (const bad of [{ enabled: 'ya' }, {}, null]) {
      expect(() => setTrackColor(db, bad)).toThrow(AppError)
    }
  })
})
