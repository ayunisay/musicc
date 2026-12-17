import { readFile } from 'fs/promises'
import { dirname, basename, extname, join } from 'path'
import type { DB } from '../db/connection'
import { AppError } from '../errors'
import { parseLyrics } from '../../shared/lrc'
import type { Lyrics } from '../../shared/types'
import { requireInt, requireRecord } from './validate'

export type ReadEmbeddedLyrics = (path: string) => Promise<string | null>

const readText = (p: string): Promise<string | null> => readFile(p, 'utf8').catch(() => null)

/**
 * Lirik sebuah lagu, berurutan: "<nama lagu>.lrc" lalu "<nama lagu>.txt" di folder yang sama,
 * lalu lirik yang tertanam di tag. null bila tidak ada sama sekali.
 */
export async function getLyrics(
  db: DB,
  req: unknown,
  readEmbedded: ReadEmbeddedLyrics
): Promise<Lyrics | null> {
  const trackId = requireInt(requireRecord(req, 'req').trackId, 'trackId', 1)
  const path = db.prepare('SELECT path FROM tracks WHERE id = ?').pluck().get(trackId) as
    string | undefined
  if (path === undefined) throw new AppError('NOT_FOUND', `Lagu ${trackId} tidak ditemukan`)

  const stem = join(dirname(path), basename(path, extname(path)))
  for (const source of ['lrc', 'txt'] as const) {
    const raw = await readText(`${stem}.${source}`)
    if (raw?.trim()) return { source, ...parseLyrics(raw) }
  }
  const embedded = await readEmbedded(path).catch(() => null)
  if (embedded?.trim()) return { source: 'embedded', ...parseLyrics(embedded) }
  return null
}
