import type { DB } from '../db/connection'
import { AppError } from '../errors'
import type { TrayPlayback } from '../../shared/types'
import { getSetting, setSetting } from './settings'
import { requireRecord } from './validate'

const CLOSE_TO_TRAY_KEY = 'closeToTray'
const HINT_KEY = 'trayHintShown'
const MAX_TEXT = 200

/** Tombol X menyembunyikan jendela ke tray (bawaan) atau menutup Musicc. */
export function getCloseToTray(db: DB): boolean {
  return getSetting(db, CLOSE_TO_TRAY_KEY) !== false
}

export function setCloseToTray(db: DB, input: unknown): boolean {
  const enabled = requireRecord(input, 'req').enabled
  if (typeof enabled !== 'boolean') throw new AppError('INVALID_INPUT', 'enabled harus boolean')
  setSetting(db, CLOSE_TO_TRAY_KEY, enabled)
  return enabled
}

/** Pemberitahuan "Musicc masih berjalan" cukup sekali seumur instalasi. */
export function takeTrayHint(db: DB): boolean {
  if (getSetting(db, HINT_KEY) === true) return false
  setSetting(db, HINT_KEY, true)
  return true
}

const text = (v: unknown, name: string): string => {
  if (typeof v !== 'string') throw new AppError('INVALID_INPUT', `${name} harus string`)
  return v.slice(0, MAX_TEXT)
}

/** Status pemutaran dari renderer (tidak tepercaya) untuk tooltip + menu tray. */
export function parseTrayPlayback(input: unknown): TrayPlayback {
  const r = requireRecord(input, 'req')
  if (typeof r.playing !== 'boolean' || typeof r.hasTrack !== 'boolean') {
    throw new AppError('INVALID_INPUT', 'playing dan hasTrack harus boolean')
  }
  return {
    title: text(r.title, 'title'),
    artist: text(r.artist, 'artist'),
    playing: r.playing,
    hasTrack: r.hasTrack
  }
}
