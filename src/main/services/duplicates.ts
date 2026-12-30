import { dirname } from 'path'
import type { DB } from '../db/connection'
import { AppError } from '../errors'
import { pruneOrphans, UNKNOWN_ARTIST_ID } from '../scanner/entities'
import { normalize } from '../../shared/normalize'
import type { DuplicateGroup, DuplicateTrack } from '../../shared/types'
import { compactPlaylists } from './playlists'
import { SELECT_TRACK_ROW } from './tracks'
import { requireInt, requireRecord } from './validate'

// Deteksi lagu dobel (di luar roadmap) — rasional: docs/specs/lagu-dobel.md
//
// Dua lagu dianggap dobel kalau:
//  - fingerprint audionya sama (file yang sama, disalin ke tempat lain) → "identik", atau
//  - judul (tanpa embel-embel video) dan artisnya sama, durasinya selisih ≤ 3 detik
//    → "kemungkinan sama" (mis. lagu yang sama diunduh dua kali), kecuali pasangan itu
//    sudah ditandai "Bukan dobel".
// Lagu yang hilang dari disk (status bukan 'ok') tidak ikut.

export const DURATION_TOLERANCE_MS = 3000

/** Embel-embel judul video yang tidak membedakan lagu, mis. "(Official Audio)", "[MV]". */
const NOISE_SEGMENT =
  /[([【][^)\]】]*\b(official|audio|video|m\/?v|lyrics?|lyric video|visuali[sz]er|hd|hq|4k)\b[^)\]】]*[)\]】]/giu

/** Kunci judul untuk mencocokkan lagu dobel. */
export function dupTitleKey(title: string): string {
  return normalize(title.replace(NOISE_SEGMENT, ' '))
}

interface Candidate {
  id: number
  fingerprint: string
  title: string
  artistId: number
  durationMs: number | null
  bitrate: number | null
  fileSize: number
  addedAt: number
}

const pairKey = (a: string, b: string): string => (a < b ? `${a}\n${b}` : `${b}\n${a}`)

/** Kelompok id lagu yang saling dobel (komponen terhubung), plus jenisnya. */
export function groupDuplicates(
  tracks: readonly Candidate[],
  ignored: ReadonlySet<string>
): { kind: 'exact' | 'similar'; ids: number[] }[] {
  const parent = new Map<number, number>()
  const find = (x: number): number => {
    let r = x
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  const union = (a: number, b: number): void => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb))
  }
  for (const t of tracks) parent.set(t.id, t.id)

  const byFp = new Map<string, Candidate[]>()
  const byTitle = new Map<string, Candidate[]>()
  for (const t of tracks) {
    byFp.set(t.fingerprint, [...(byFp.get(t.fingerprint) ?? []), t])
    const key = dupTitleKey(t.title)
    if (key) byTitle.set(key, [...(byTitle.get(key) ?? []), t])
  }
  for (const same of byFp.values()) for (const t of same.slice(1)) union(same[0].id, t.id)
  for (const same of byTitle.values()) {
    for (let i = 0; i < same.length; i++) {
      for (let j = i + 1; j < same.length; j++) {
        const a = same[i]
        const b = same[j]
        if (a.fingerprint === b.fingerprint) continue
        const artistOk =
          a.artistId === b.artistId ||
          a.artistId === UNKNOWN_ARTIST_ID ||
          b.artistId === UNKNOWN_ARTIST_ID
        const durOk =
          a.durationMs !== null &&
          b.durationMs !== null &&
          Math.abs(a.durationMs - b.durationMs) <= DURATION_TOLERANCE_MS
        if (artistOk && durOk && !ignored.has(pairKey(a.fingerprint, b.fingerprint))) {
          union(a.id, b.id)
        }
      }
    }
  }

  const groups = new Map<number, Candidate[]>()
  for (const t of tracks) {
    const r = find(t.id)
    groups.set(r, [...(groups.get(r) ?? []), t])
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({
      kind: g.every((t) => t.fingerprint === g[0].fingerprint) ? ('exact' as const) : 'similar',
      ids: g.map((t) => t.id)
    }))
}

/** Salinan yang disarankan disimpan: bitrate tertinggi, lalu file terbesar, lalu yang lebih dulu. */
export function pickKeeper(tracks: readonly Candidate[]): number {
  const best = [...tracks].sort(
    (a, b) =>
      (b.bitrate ?? 0) - (a.bitrate ?? 0) ||
      b.fileSize - a.fileSize ||
      a.addedAt - b.addedAt ||
      a.id - b.id
  )[0]
  return best.id
}

function loadCandidates(db: DB): Candidate[] {
  return db
    .prepare(
      `SELECT id, fingerprint, title, artist_id AS artistId, duration_ms AS durationMs,
              bitrate, file_size AS fileSize, added_at AS addedAt
       FROM tracks WHERE status = 'ok' ORDER BY id`
    )
    .all() as Candidate[]
}

function loadIgnored(db: DB): Set<string> {
  const rows = db.prepare('SELECT fp_a AS a, fp_b AS b FROM duplicate_ignores').all() as {
    a: string
    b: string
  }[]
  return new Set(rows.map((r) => pairKey(r.a, r.b)))
}

function rawGroups(db: DB): { kind: 'exact' | 'similar'; tracks: Candidate[] }[] {
  const cands = loadCandidates(db)
  const byId = new Map(cands.map((c) => [c.id, c]))
  return groupDuplicates(cands, loadIgnored(db)).map((g) => ({
    kind: g.kind,
    tracks: g.ids.map((id) => byId.get(id)!)
  }))
}

/** Semua kelompok lagu dobel, lengkap untuk ditampilkan. */
export function listDuplicates(db: DB): DuplicateGroup[] {
  const groups = rawGroups(db)
  if (groups.length === 0) return []
  const ids = groups.flatMap((g) => g.tracks.map((t) => t.id))
  const marks = ids.map(() => '?').join(',')
  const rows = db
    .prepare(
      `${SELECT_TRACK_ROW.replace(
        'SELECT t.id,',
        `SELECT t.path AS path, t.bitrate AS bitrate,
         t.file_size AS fileSize,
         (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.track_id = t.id) AS playlistCount,
         EXISTS (SELECT 1 FROM favorites f WHERE f.track_id = t.id) AS liked, t.id,`
      )}
       WHERE t.id IN (${marks})`
    )
    .all(...ids) as (Omit<DuplicateTrack, 'folder' | 'keep' | 'liked'> & {
    path: string
    liked: number
  })[]
  const byId = new Map(rows.map((r) => [r.id, r]))
  return groups.map((g) => {
    const keeper = pickKeeper(g.tracks)
    return {
      kind: g.kind,
      tracks: g.tracks.map((c) => {
        const { path, liked, ...row } = byId.get(c.id)!
        return { ...row, folder: dirname(path), liked: liked === 1, keep: c.id === keeper }
      })
    }
  })
}

/** Jumlah kelompok lagu dobel (untuk menampilkan menu di sidebar). */
export function countDuplicates(db: DB): number {
  return rawGroups(db).length
}

/** "Bukan dobel": pasangan fingerprint berbeda di kelompok ini tidak dicocokkan lagi. */
export function ignoreDuplicates(db: DB, input: unknown, now = Date.now()): { ignored: number } {
  const raw = requireRecord(input, 'req').trackIds
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 100) {
    throw new AppError('INVALID_INPUT', 'trackIds harus berisi 2–100 id lagu')
  }
  const ids = raw.map((v, i) => requireInt(v, `trackIds[${i}]`, 1))
  const fps = [
    ...new Set(
      (
        db
          .prepare(`SELECT fingerprint FROM tracks WHERE id IN (${ids.map(() => '?').join(',')})`)
          .pluck()
          .all(...ids) as string[]
      ).sort()
    )
  ]
  const insert = db.prepare(
    'INSERT OR IGNORE INTO duplicate_ignores (fp_a, fp_b, created_at) VALUES (?, ?, ?)'
  )
  let ignored = 0
  db.transaction(() => {
    for (let i = 0; i < fps.length; i++) {
      for (let j = i + 1; j < fps.length; j++) ignored += insert.run(fps[i], fps[j], now).changes
    }
  })()
  return { ignored }
}

export interface TrashPlan {
  trackId: number
  keepId: number
  path: string
}

/**
 * Memeriksa permintaan "buang": kedua lagu harus ada di kelompok dobel yang sama (supaya renderer
 * tidak bisa membuang file sembarangan). Mengembalikan path file yang akan dibuang.
 */
export function planTrash(db: DB, input: unknown): TrashPlan {
  const r = requireRecord(input, 'req')
  const trackId = requireInt(r.trackId, 'trackId', 1)
  const keepId = requireInt(r.keepId, 'keepId', 1)
  if (trackId === keepId) throw new AppError('INVALID_INPUT', 'Lagu yang dibuang dan disimpan sama')
  const group = rawGroups(db).find((g) => g.tracks.some((t) => t.id === trackId))
  if (!group || !group.tracks.some((t) => t.id === keepId)) {
    throw new AppError('INVALID_INPUT', 'Kedua lagu tidak ada di kelompok lagu dobel yang sama')
  }
  const path = db.prepare('SELECT path FROM tracks WHERE id = ?').pluck().get(trackId) as string
  return { trackId, keepId, path }
}

/**
 * Setelah file dibuang ke Recycle Bin: playlist dan ❤ milik lagu itu dipindah ke salinan yang
 * disimpan (urutan di playlist tetap; kalau salinannya sudah ada di playlist itu, cukup dihapus),
 * lalu lagunya dihapus dari pustaka.
 */
export function forgetTrashed(
  db: DB,
  plan: TrashPlan,
  now = Date.now()
): { changedPlaylistIds: number[]; favoritesChanged: boolean } {
  return db.transaction(() => {
    const { trackId, keepId } = plan
    const changedPlaylistIds = db
      .prepare('SELECT playlist_id FROM playlist_tracks WHERE track_id = ? ORDER BY playlist_id')
      .pluck()
      .all(trackId) as number[]
    db.prepare(
      `UPDATE playlist_tracks SET track_id = @keepId
       WHERE track_id = @trackId
         AND playlist_id NOT IN (SELECT playlist_id FROM playlist_tracks WHERE track_id = @keepId)`
    ).run({ trackId, keepId })
    db.prepare('DELETE FROM playlist_tracks WHERE track_id = ?').run(trackId)

    const fav = db
      .prepare('SELECT added_at FROM favorites WHERE track_id = ?')
      .pluck()
      .get(trackId) as number | undefined
    if (fav !== undefined) {
      db.prepare('INSERT OR IGNORE INTO favorites (track_id, added_at) VALUES (?, ?)').run(
        keepId,
        fav
      )
    }

    // Riwayat putar (Rekap) ikut pindah, supaya hitungan lagu yang sama tidak terpecah.
    db.prepare(
      `UPDATE plays SET fingerprint = (SELECT fingerprint FROM tracks WHERE id = @keepId)
       WHERE fingerprint = (SELECT fingerprint FROM tracks WHERE id = @trackId)`
    ).run({ trackId, keepId })

    db.prepare('DELETE FROM tracks WHERE id = ?').run(trackId)
    pruneOrphans(db)
    compactPlaylists(db, changedPlaylistIds, now)
    return { changedPlaylistIds, favoritesChanged: fav !== undefined }
  })()
}
