import type { DB } from '../db/connection'
import { AppError } from '../errors'
import type { ThemePref } from '../../shared/types'
import { getSetting, setSetting } from './settings'
import { requireRecord } from './validate'

const KEY = 'theme'
const TRACK_COLOR_KEY = 'trackColor'
const VALUES: readonly ThemePref[] = ['system', 'light', 'dark']

const isTheme = (v: unknown): v is ThemePref => VALUES.includes(v as ThemePref)

/** Tema tersimpan; belum diatur / rusak → 'system'. */
export function getTheme(db: DB): ThemePref {
  const v = getSetting(db, KEY)
  return isTheme(v) ? v : 'system'
}

export function setTheme(db: DB, req: unknown): ThemePref {
  const theme = (req as { theme?: unknown } | null)?.theme
  if (!isTheme(theme)) {
    throw new AppError('INVALID_INPUT', `Tema harus salah satu dari: ${VALUES.join(', ')}`)
  }
  setSetting(db, KEY, theme)
  return theme
}

/** Warna app mengikuti lagu yang diputar (bawaan: aktif). */
export function getTrackColor(db: DB): boolean {
  return getSetting(db, TRACK_COLOR_KEY) !== false
}

export function setTrackColor(db: DB, input: unknown): boolean {
  const enabled = requireRecord(input, 'req').enabled
  if (typeof enabled !== 'boolean') throw new AppError('INVALID_INPUT', 'enabled harus boolean')
  setSetting(db, TRACK_COLOR_KEY, enabled)
  return enabled
}
