import { describe, expect, it, vi, type Mock } from 'vitest'
import { AppError } from '../src/main/errors'
import {
  getCloseToTray,
  parseTrayPlayback,
  setCloseToTray,
  takeTrayHint
} from '../src/main/services/tray'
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
