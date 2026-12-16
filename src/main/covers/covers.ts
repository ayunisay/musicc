import { createHash } from 'crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import type { DB } from '../db/connection'

/**
 * Thumbnail cover album (tahap 0.7).
 *
 * `albums.cover_path`:
 *   NULL           → belum dicek
 *   ''             → sudah dicek, tidak ada cover (dicek ulang bila salah satu lagunya berubah)
 *   '<id>-<h>.jpg' → nama file thumbnail di folder covers; juga dipakai sebagai cache-buster URL
 *
 * Sumber cover, berurutan: gambar yang tertanam di tag (beberapa lagu pertama album),
 * lalu file gambar di folder album (cover.jpg, folder.jpg, ...).
 * Inti modul ini bebas Electron; pembuat thumbnail (nativeImage) diinjeksi.
 */

export const NO_COVER = ''
export const THUMB_SIZE = 300
const TRACKS_TO_TRY = 3
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const THUMB_NAME = /^(\d+)-[0-9a-f]{10}\.jpg$/
const FOLDER_IMAGE_NAMES = ['cover', 'folder', 'front', 'album']
const FOLDER_IMAGE_EXTS = ['.jpg', '.jpeg', '.png']

export interface CoverStore {
  write(name: string, data: Uint8Array): Promise<void>
  remove(name: string): Promise<void>
  list(): Promise<string[]>
}

export interface CoverDeps {
  /** Gambar tertanam di tag lagu; null bila tidak ada. */
  readPicture(path: string): Promise<Uint8Array | null>
  /** Gambar cover di folder; null bila tidak ada. */
  readFolderImage(dir: string): Promise<Uint8Array | null>
  /** Thumbnail JPEG; null bila format gambar tidak didukung / rusak. */
  makeThumb(image: Uint8Array): Uint8Array | null
  store: CoverStore
}

export interface CoverPassResult {
  /** Album yang cover_path-nya berubah (dibuat / tidak ada). */
  changed: number[]
  created: number
  none: number
  removedFiles: number
}

export function isThumbName(name: string): boolean {
  return THUMB_NAME.test(name)
}

const yieldToLoop = (): Promise<void> => new Promise((r) => setImmediate(r))

/** Album yang dulu "tanpa cover" dicek ulang bila salah satu lagunya baru ditambah/diubah. */
export function resetNoCover(db: DB, trackIds: number[]): number {
  if (trackIds.length === 0) return 0
  return db
    .prepare(
      `UPDATE albums SET cover_path = NULL
       WHERE cover_path = '' AND id IN (
         SELECT album_id FROM tracks WHERE id IN (SELECT value FROM json_each(?)))`
    )
    .run(JSON.stringify(trackIds)).changes
}

async function findImage(paths: string[], deps: CoverDeps): Promise<Uint8Array | null> {
  for (const p of paths) {
    const pic = await deps.readPicture(p).catch(() => null)
    if (pic && pic.length > 0) {
      const thumb = deps.makeThumb(pic)
      if (thumb) return thumb
    }
  }
  const dirs = [...new Set(paths.map((p) => dirname(p)))]
  for (const d of dirs) {
    const img = await deps.readFolderImage(d).catch(() => null)
    if (img && img.length > 0) {
      const thumb = deps.makeThumb(img)
      if (thumb) return thumb
    }
  }
  return null
}

/** Membuat thumbnail untuk semua album yang belum dicek, lalu membuang file thumbnail yatim. */
export async function updateCovers(
  db: DB,
  deps: CoverDeps,
  opts: { isCancelled?: () => boolean } = {}
): Promise<CoverPassResult> {
  const res: CoverPassResult = { changed: [], created: 0, none: 0, removedFiles: 0 }
  const pending = db
    .prepare('SELECT id FROM albums WHERE cover_path IS NULL ORDER BY id')
    .pluck()
    .all() as number[]
  const trackPaths = db
    .prepare(
      `SELECT path FROM tracks WHERE album_id = ? AND status = 'ok'
       ORDER BY disc_no IS NULL, disc_no, track_no IS NULL, track_no, id LIMIT ${TRACKS_TO_TRY}`
    )
    .pluck()
  const setCover = db.prepare(
    'UPDATE albums SET cover_path = ? WHERE id = ? AND cover_path IS NULL'
  )

  for (const albumId of pending) {
    if (opts.isCancelled?.()) return res
    const paths = trackPaths.all(albumId) as string[]
    if (paths.length === 0) continue // belum ada lagu yang bisa dibaca; coba lagi nanti

    const thumb = await findImage(paths, deps)
    let value = NO_COVER
    if (thumb) {
      const hash = createHash('sha1').update(thumb).digest('hex').slice(0, 10)
      value = `${albumId}-${hash}.jpg`
      await deps.store.write(value, thumb)
    }
    // Album bisa terhapus / berubah selama menunggu I/O; `AND cover_path IS NULL` menjaga itu.
    if (setCover.run(value, albumId).changes > 0) {
      res.changed.push(albumId)
      if (thumb) res.created++
      else res.none++
    }
    await yieldToLoop()
  }

  res.removedFiles = await removeOrphanThumbs(db, deps.store)
  return res
}

/** Menghapus file thumbnail yang tidak lagi dirujuk album mana pun (album terhapus / diganti). */
export async function removeOrphanThumbs(db: DB, store: CoverStore): Promise<number> {
  const used = new Set(
    db.prepare("SELECT cover_path FROM albums WHERE cover_path <> ''").pluck().all() as string[]
  )
  let removed = 0
  for (const name of await store.list()) {
    if (isThumbName(name) && !used.has(name)) {
      await store.remove(name)
      removed++
    }
  }
  return removed
}

// ---------- implementasi I/O bawaan (fs) ----------

export function fsCoverStore(dir: string): CoverStore {
  return {
    async write(name, data) {
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, name), data)
    },
    async remove(name) {
      await rm(join(dir, name), { force: true })
    },
    async list() {
      try {
        return await readdir(dir)
      } catch {
        return []
      }
    }
  }
}

/** Mencari cover.jpg / folder.png / ... (tidak peka huruf besar-kecil) di folder album. */
export async function readFolderImage(dir: string): Promise<Uint8Array | null> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return null
  }
  const byLower = new Map(names.map((n) => [n.toLowerCase(), n]))
  for (const base of FOLDER_IMAGE_NAMES) {
    for (const ext of FOLDER_IMAGE_EXTS) {
      const actual = byLower.get(base + ext)
      if (!actual) continue
      const p = join(dir, actual)
      try {
        const s = await stat(p)
        if (s.isFile() && s.size > 0 && s.size <= MAX_IMAGE_BYTES) return await readFile(p)
      } catch {
        // lanjut ke kandidat berikutnya
      }
    }
  }
  return null
}

/** Path thumbnail yang aman untuk disajikan; null bila nama tidak sesuai pola. */
export function thumbPath(dir: string, name: string): string | null {
  return isThumbName(name) ? join(dir, name) : null
}
