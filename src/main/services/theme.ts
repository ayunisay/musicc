import type { DB } from '../db/connection'
import { AppError } from '../errors'
import type { ThemePref } from '../../shared/types'
import { getSetting, setSetting } from './settings'

const KEY = 'theme'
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
