import { basename, extname } from 'path'
import type { DB } from '../db/connection'
import { EntityResolver, pruneOrphans, UNKNOWN_ARTIST_ID } from '../scanner/entities'
import { isMessyTitle, tidyTrack, type FileNameGuess } from '../scanner/filename'
import { normalize } from '../../shared/normalize'
import { getSetting, setSetting } from './settings'

/** Naikkan bila aturan di scanner/filename.ts berubah, supaya lagu lama ikut dirapikan ulang. */
export const TITLE_RULES_VERSION = 2
const KEY = 'titleRulesVersion'

const baseOf = (fileName: string): string => basename(fileName, extname(fileName))

/** Judul hasil tebakan dari nama file: utuh, atau sudah dipotong oleh aturan versi lama. */
const fromFileName = (title: string, base: string): boolean => {
  const t = normalize(title)
  return t !== '' && normalize(base).startsWith(t)
}

interface Row {
  id: number
  title: string
  fileName: string
  artistId: number
  artist: string
}

/**
 * Merapikan judul/artis lagu yang SUDAH ada di pustaka (file tak berubah tidak dibaca ulang oleh
 * scanner). Hanya lagu yang judulnya berantakan atau sama dengan nama file yang disentuh.
 * Jalan sekali per versi aturan. Mengembalikan id lagu yang berubah.
 */
export function tidyExistingTitles(db: DB): number[] {
  if (getSetting(db, KEY) === TITLE_RULES_VERSION) return []

  const rows = (
    db
      .prepare(
        `SELECT t.id, t.title, t.file_name AS fileName, t.artist_id AS artistId, a.name AS artist
         FROM tracks t JOIN artists a ON a.id = t.artist_id`
      )
      .all() as Row[]
  ).filter((r) => isMessyTitle(r.title) || fromFileName(r.title, baseOf(r.fileName)))

  const known = db
    .prepare('SELECT name FROM artists WHERE id != ?')
    .pluck()
    .all(UNKNOWN_ARTIST_ID) as string[]
  const run = (): FileNameGuess[] =>
    rows.map((r) => {
      const base = baseOf(r.fileName)
      const tag = {
        title: fromFileName(r.title, base) ? null : r.title,
        artist: r.artistId === UNKNOWN_ARTIST_ID ? null : r.artist
      }
      return tidyTrack(tag, base, known)
    })
  for (const g of run()) if (g.artist) known.push(g.artist)
  const guesses = run()

  const entities = new EntityResolver(db)
  const update = db.prepare(
    'UPDATE tracks SET title = ?, artist_id = ?, updated_at = ? WHERE id = ?'
  )
  const changed: number[] = []
  db.transaction(() => {
    const now = Date.now()
    rows.forEach((r, i) => {
      const g = guesses[i]
      const artistId = entities.artistId(g.artist)
      if (g.title === r.title && artistId === r.artistId) return
      update.run(g.title, artistId, now, r.id)
      changed.push(r.id)
    })
    if (changed.length > 0) pruneOrphans(db)
    setSetting(db, KEY, TITLE_RULES_VERSION)
  })()
  return changed
}
