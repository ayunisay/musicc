import { inflateSync } from 'zlib'
import { describe, expect, it, vi, type Mock } from 'vitest'
import { AppError } from '../src/main/errors'
import {
  getCloseToTray,
  parseTrayPlayback,
  setCloseToTray,
  takeTrayHint
} from '../src/main/services/tray'
import { encodePng, glyphPixels, thumbarSpec } from '../src/main/thumbarIcons'
import { EMPTY_PLAYBACK, trayMenuTemplate, trayTooltip } from '../src/main/trayMenu'
import type { TrayPlayback } from '../src/shared/types'
import type { TrayActions } from '../src/main/trayMenu'
import { memoryDb } from './helpers'

const song: TrayPlayback = { title: 'Voyager', artist: 'Daft Punk', playing: true, hasTrack: true }

describe('pengaturan tray', () => {
  it('tombol X menyembunyikan ke tray secara bawaan, dan bisa dimatikan', () => {
    const db = memoryDb()
    expect(getCloseToTray(db)).toBe(true)
    expect(setCloseToTray(db, { enabled: false })).toBe(false)
    expect(getCloseToTray(db)).toBe(false)
    expect(setCloseToTray(db, { enabled: true })).toBe(true)
    expect(getCloseToTray(db)).toBe(true)
  })

  it('menolak nilai yang bukan boolean', () => {
    const db = memoryDb()
    expect(() => setCloseToTray(db, { enabled: 'ya' })).toThrow(AppError)
    expect(() => setCloseToTray(db, null)).toThrow(AppError)
  })

  it('pemberitahuan "masih berjalan" hanya sekali', () => {
    const db = memoryDb()
    expect(takeTrayHint(db)).toBe(true)
    expect(takeTrayHint(db)).toBe(false)
    expect(takeTrayHint(db)).toBe(false)
  })

  it('memvalidasi dan memotong status dari renderer', () => {
    const p = parseTrayPlayback({ ...song, title: 'x'.repeat(500) })
    expect(p.title).toHaveLength(200)
    expect(p.artist).toBe('Daft Punk')
    expect(() => parseTrayPlayback({ ...song, playing: 'ya' })).toThrow(AppError)
    expect(() => parseTrayPlayback({ ...song, title: 5 })).toThrow(AppError)
    expect(() => parseTrayPlayback('x')).toThrow(AppError)
  })
})

describe('menu dan tooltip tray', () => {
  const actions = (): {
    command: Mock<TrayActions['command']>
    show: Mock<() => void>
    quit: Mock<() => void>
  } => ({
    command: vi.fn<TrayActions['command']>(),
    show: vi.fn<() => void>(),
    quit: vi.fn<() => void>()
  })

  it('tooltip berisi lagu aktif, atau "Musicc" saat kosong', () => {
    expect(trayTooltip(EMPTY_PLAYBACK)).toBe('Musicc')
    expect(trayTooltip(song)).toBe('Voyager — Daft Punk · Musicc')
    expect(trayTooltip({ ...song, artist: '' })).toBe('Voyager · Musicc')
    const long = trayTooltip({ ...song, title: 'y'.repeat(300) })
    expect(long).toHaveLength(127)
    expect(long.endsWith('…')).toBe(true)
  })

  it('label Putar/Jeda mengikuti status, dan tombolnya memanggil perintah yang benar', () => {
    const a = actions()
    const items = trayMenuTemplate(song, a)
    const byLabel = (l: string): (typeof items)[number] => items.find((i) => i.label === l)!
    expect(items[0]).toMatchObject({ label: 'Voyager — Daft Punk', enabled: false })
    expect(byLabel('Jeda').enabled).toBe(true)
    expect(trayMenuTemplate({ ...song, playing: false }, a).some((i) => i.label === 'Putar')).toBe(
      true
    )
    const click = (l: string): void => (byLabel(l).click as () => void)()
    click('Jeda')
    click('Berikutnya')
    click('Sebelumnya')
    click('Tampilkan Musicc')
    click('Keluar')
    expect(a.command.mock.calls).toEqual([['toggle'], ['next'], ['prev']])
    expect(a.show).toHaveBeenCalledOnce()
    expect(a.quit).toHaveBeenCalledOnce()
  })

  it('tanpa lagu, tombol pemutar dimatikan tapi Tampilkan/Keluar tetap bisa', () => {
    const items = trayMenuTemplate(EMPTY_PLAYBACK, actions())
    expect(items[0].label).toBe('Tidak ada lagu')
    for (const l of ['Putar', 'Berikutnya', 'Sebelumnya']) {
      expect(items.find((i) => i.label === l)?.enabled).toBe(false)
    }
    for (const l of ['Tampilkan Musicc', 'Keluar']) {
      expect(items.find((i) => i.label === l)?.enabled).not.toBe(false)
    }
  })

  it('tanda & di judul ditampilkan apa adanya (bukan penanda shortcut Windows)', () => {
    const items = trayMenuTemplate({ ...song, title: 'Rock & Roll' }, actions())
    expect(items[0].label).toBe('Rock && Roll — Daft Punk')
  })
})

describe('tombol thumbnail taskbar', () => {
  it('urutan ⏮ ⏯ ⏭, ikon tengah ikut status, mati semua tanpa lagu', () => {
    expect(thumbarSpec(song).map((b) => [b.glyph, b.action, b.tooltip, b.enabled])).toEqual([
      ['prev', 'prev', 'Sebelumnya', true],
      ['pause', 'toggle', 'Jeda', true],
      ['next', 'next', 'Berikutnya', true]
    ])
    expect(thumbarSpec({ ...song, playing: false })[1]).toMatchObject({
      glyph: 'play',
      tooltip: 'Putar'
    })
    expect(thumbarSpec(EMPTY_PLAYBACK).every((b) => !b.enabled)).toBe(true)
  })

  it('ikon digambar dengan warna yang diminta dan tepi transparan', () => {
    for (const g of ['prev', 'play', 'pause', 'next'] as const) {
      for (const size of [16, 20, 24, 32]) {
        const px = glyphPixels(g, size, [255, 255, 255])
        expect(px).toHaveLength(size * size * 4)
        const alpha = (x: number, y: number): number => px[(y * size + x) * 4 + 3]
        let filled = 0
        for (let i = 3; i < px.length; i += 4) if (px[i] > 127) filled++
        expect(filled / (size * size)).toBeGreaterThan(0.15) // cukup tebal untuk terlihat
        expect(filled / (size * size)).toBeLessThan(0.6)
        expect(alpha(0, 0)).toBe(0) // pojok kosong
        expect(alpha(size - 1, size - 1)).toBe(0)
        expect(px[0]).toBe(255)
      }
    }
  })

  it('⏮ adalah cermin ⏭', () => {
    const size = 32
    const prev = glyphPixels('prev', size, [0, 0, 0])
    const next = glyphPixels('next', size, [0, 0, 0])
    let diff = 0
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        diff += Math.abs(prev[(y * size + x) * 4 + 3] - next[(y * size + (size - 1 - x)) * 4 + 3])
      }
    }
    expect(diff / (size * size)).toBeLessThan(2)
  })

  it('menghasilkan PNG yang sah', () => {
    const png = encodePng(glyphPixels('play', 16, [255, 255, 255]), 16, 16)
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(png.toString('ascii', 12, 16)).toBe('IHDR')
    expect(png.readUInt32BE(16)).toBe(16)
    expect(png.readUInt32BE(20)).toBe(16)
    expect(png.toString('ascii', png.length - 8, png.length - 4)).toBe('IEND')
    // isi IDAT bisa dibuka lagi dan sama dengan piksel aslinya
    const idatLen = png.readUInt32BE(33)
    expect(png.toString('ascii', 37, 41)).toBe('IDAT')
    const raw = inflateSync(png.subarray(41, 41 + idatLen))
    expect(raw).toHaveLength((16 * 4 + 1) * 16)
    expect(raw[0]).toBe(0)
    expect([...raw.subarray(1, 65)]).toEqual([
      ...glyphPixels('play', 16, [255, 255, 255]).subarray(0, 64)
    ])
  })
})
