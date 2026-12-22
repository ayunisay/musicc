import { basename, extname } from 'path'
import { tidyTrack, type FileNameGuess } from './filename'
import type { DB } from '../db/connection'
import { EntityResolver, pruneOrphans, UNKNOWN_ARTIST_ID } from './entities'
import type { FileEntry, ReadMetaResult, ScanDeps, ScanResult, TrackMeta } from './types'
import { walkAudioFiles } from './walk'

const READ_CONCURRENCY = 8
// Batch kecil + jeda antar-batch supaya event loop main tidak tertahan lama (IPC tetap responsif).
const WRITE_BATCH = 100
const PROGRESS_EVERY = 50

interface ExistingTrack {
  id: number
  path: string
  fileSize: number
  fileMtime: number
  status: 'ok' | 'missing' | 'error'
}

interface ReadFile {
  file: FileEntry
  fingerprint: string
  meta: ReadMetaResult
  /** Diisi bila file ini sudah ada di DB di path yang sama (isi berubah). */
  existingId?: number
}

type Write =
  | { kind: 'insert'; r: ReadFile }
  | { kind: 'update'; id: number; r: ReadFile } // isi berubah di path sama, atau file dipindah
  | { kind: 'restore'; id: number }
  | { kind: 'missing'; id: number }

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

const titleFromFile = (path: string): string => basename(path, extname(path))

/**
 * Menyelaraskan isi DB dengan isi satu folder pustaka di disk.
 *
 * - File tak berubah (size + mtime sama) → tidak ada penulisan sama sekali.
 * - File berubah di path yang sama → tag dibaca ulang, id tetap.
 * - File baru yang fingerprint-nya cocok dengan lagu yang hilang → dianggap DIPINDAH: id tetap,
 *   path diperbarui. (Lagu "hilang" = berstatus missing, atau file-nya tidak ada lagi di disk.)
 * - File di DB yang tidak ada lagi di disk → status 'missing' (tidak dihapus, supaya playlist utuh).
 */
export async function scanFolder(
  db: DB,
  folder: { id: number; path: string },
  deps: ScanDeps
): Promise<ScanResult> {
  // ---- 1. telusuri disk
  const walk = await walkAudioFiles(folder.path)
  deps.onProgress?.({ phase: 'walking', scanned: walk.files.length, total: null })

  const existing = db
    .prepare(
      `SELECT id, path, file_size AS fileSize, file_mtime AS fileMtime, status
       FROM tracks WHERE folder_id = ?`
    )
    .all(folder.id) as ExistingTrack[]
  const byPath = new Map(existing.map((t) => [t.path, t]))
  const onDisk = new Set(walk.files.map((f) => f.path))

  // ---- 2. klasifikasi
  const writes: Write[] = []
  const toRead: { file: FileEntry; existingId?: number }[] = []
  let unchanged = 0

  for (const file of walk.files) {
    const t = byPath.get(file.path)
    if (!t) {
      toRead.push({ file })
    } else if (t.fileSize !== file.size || t.fileMtime !== file.mtimeMs) {
      toRead.push({ file, existingId: t.id })
    } else if (t.status === 'missing') {
      writes.push({ kind: 'restore', id: t.id })
    } else {
      unchanged++
    }
  }

  // ---- 3. baca tag + fingerprint (async, paralel terbatas)
  let scanned = 0
  const total = toRead.length
  deps.onProgress?.({ phase: 'reading', scanned, total })
  const read = await mapLimit(toRead, READ_CONCURRENCY, async ({ file, existingId }) => {
    const [fingerprint, meta] = await Promise.all([
      deps.fingerprint(file.path, file.size).catch(() => `unreadable:${file.path}`),
      deps.readMeta(file.path)
    ])
    scanned++
    if (scanned % PROGRESS_EVERY === 0) deps.onProgress?.({ phase: 'reading', scanned, total })
    return { file, fingerprint, meta, existingId } satisfies ReadFile
  })

  // ---- 4. cocokkan file baru dengan lagu yang hilang (deteksi pindah)
  const claimed = new Set<number>()
  const byFingerprint = db.prepare(
    'SELECT id, path, folder_id AS folderId, status FROM tracks WHERE fingerprint = ?'
  )

  const findMovedFrom = async (fingerprint: string): Promise<number | undefined> => {
    const rows = byFingerprint.all(fingerprint) as {
      id: number
      path: string
      folderId: number
      status: string
    }[]
    for (const row of rows) {
      if (claimed.has(row.id)) continue
      const gone =
        row.folderId === folder.id
          ? !onDisk.has(row.path)
          : row.status === 'missing' || !(await deps.fileExists(row.path))
      if (gone) return row.id
    }
    return undefined
  }

  for (const r of read) {
    if (r.existingId !== undefined) {
      writes.push({ kind: 'update', id: r.existingId, r })
      continue
    }
    const movedId = await findMovedFrom(r.fingerprint)
    if (movedId !== undefined) {
      claimed.add(movedId)
      writes.push({ kind: 'update', id: movedId, r })
    } else {
      writes.push({ kind: 'insert', r })
    }
  }

  for (const t of existing) {
    if (!onDisk.has(t.path) && t.status !== 'missing' && !claimed.has(t.id)) {
      writes.push({ kind: 'missing', id: t.id })
    }
  }

  // ---- 5. tulis ke DB dalam batch transaksi
  const result = await applyWrites(db, folder.id, writes, deps.now())
  if (writes.length > 0) pruneOrphans(db)
  db.prepare('UPDATE library_folders SET last_scanned_at = ? WHERE id = ?').run(
    deps.now(),
    folder.id
  )

  deps.onProgress?.({ phase: 'done', scanned: total, total })
  return {
    ...result,
    unchanged,
    errors: read.filter((r) => !r.meta.ok).length,
    unreadableDirs: walk.unreadableDirs
  }
}

/**
 * Judul + artis akhir tiap file yang dibaca (lihat tidyTrack). Dua putaran: artis yang ditebak di
 * putaran pertama ikut dikenali di putaran kedua, mis. "Artis Judul LIVE CLIP" tanpa pemisah.
 */
function tidyWrites(db: DB, writes: Write[]): Map<ReadFile, FileNameGuess> {
  const reads = writes.flatMap((w) => (w.kind === 'insert' || w.kind === 'update' ? [w.r] : []))
  const known = db
    .prepare('SELECT name FROM artists WHERE id != ?')
    .pluck()
    .all(UNKNOWN_ARTIST_ID) as string[]
  const run = (): Map<ReadFile, FileNameGuess> =>
    new Map(
      reads.map((r) => {
        const m: Partial<TrackMeta> = r.meta.ok ? r.meta.meta : {}
        const tag = { title: m.title ?? null, artist: m.artist ?? null }
        return [r, tidyTrack(tag, titleFromFile(r.file.path), known)]
      })
    )
  if (reads.length === 0) return new Map()
  for (const g of run().values()) if (g.artist) known.push(g.artist)
  return run()
}

async function applyWrites(
  db: DB,
  folderId: number,
  writes: Write[],
  now: number
): Promise<Pick<ScanResult, 'added' | 'updated' | 'missing'>> {
  const entities = new EntityResolver(db)
  const tidied = tidyWrites(db, writes)
  const added: number[] = []
  const updated: number[] = []
  const missing: number[] = []

  const COLS = /* sql */ `
    fingerprint = @fingerprint, folder_id = @folderId, path = @path, file_name = @fileName,
    file_size = @fileSize, file_mtime = @fileMtime, title = @title, artist_id = @artistId,
    album_id = @albumId, genre = @genre, track_no = @trackNo, disc_no = @discNo, year = @year,
    duration_ms = @durationMs, codec = @codec, sample_rate = @sampleRate, bitrate = @bitrate,
    status = @status, missing_since = NULL, updated_at = @now,
    loudness_lufs = CASE WHEN fingerprint = @fingerprint THEN loudness_lufs END,
    loudness_peak = CASE WHEN fingerprint = @fingerprint THEN loudness_peak END,
    loudness_ver  = CASE WHEN fingerprint = @fingerprint THEN loudness_ver  END`
  const insert = db.prepare(
    `INSERT INTO tracks (fingerprint, folder_id, path, file_name, file_size, file_mtime, title,
       artist_id, album_id, genre, track_no, disc_no, year, duration_ms, codec, sample_rate,
       bitrate, status, added_at, updated_at)
     VALUES (@fingerprint, @folderId, @path, @fileName, @fileSize, @fileMtime, @title,
       @artistId, @albumId, @genre, @trackNo, @discNo, @year, @durationMs, @codec, @sampleRate,
       @bitrate, @status, @now, @now)`
  )
  const update = db.prepare(`UPDATE tracks SET ${COLS} WHERE id = @id`)
  const restore = db.prepare(
    "UPDATE tracks SET status = 'ok', missing_since = NULL, updated_at = ? WHERE id = ?"
  )
  const markMissing = db.prepare(
    "UPDATE tracks SET status = 'missing', missing_since = ?, updated_at = ? WHERE id = ?"
  )

  const rowParams = (r: ReadFile): Record<string, unknown> => {
    const meta: Partial<TrackMeta> = r.meta.ok ? r.meta.meta : {}
    // Tanpa tag judul → tebak judul (dan artis, bila tag artis juga kosong) dari nama file.
    const tidy = tidied.get(r)!
    const artistId = entities.artistId(tidy.artist)
    const albumArtistId = meta.albumArtist ? entities.artistId(meta.albumArtist) : artistId
    return {
      fingerprint: r.fingerprint,
      folderId,
      path: r.file.path,
      fileName: basename(r.file.path),
      fileSize: r.file.size,
      fileMtime: r.file.mtimeMs,
      title: tidy.title,
      artistId: r.meta.ok ? artistId : UNKNOWN_ARTIST_ID,
      albumId: entities.albumId(meta.album ?? null, albumArtistId, meta.year ?? null),
      genre: meta.genre ?? null,
      trackNo: meta.trackNo ?? null,
      discNo: meta.discNo ?? null,
      year: meta.year ?? null,
      durationMs: meta.durationMs ?? null,
      codec: meta.codec ?? null,
      sampleRate: meta.sampleRate ?? null,
      bitrate: meta.bitrate ?? null,
      status: r.meta.ok ? 'ok' : 'error',
      now
    }
  }

  const runBatch = db.transaction((batch: Write[]) => {
    for (const w of batch) {
      switch (w.kind) {
        case 'insert':
          added.push(Number(insert.run(rowParams(w.r)).lastInsertRowid))
          break
        case 'update':
          update.run({ ...rowParams(w.r), id: w.id })
          updated.push(w.id)
          break
        case 'restore':
          restore.run(now, w.id)
          updated.push(w.id)
          break
        case 'missing':
          markMissing.run(now, now, w.id)
          missing.push(w.id)
          break
      }
    }
  })

  for (let i = 0; i < writes.length; i += WRITE_BATCH) {
    runBatch(writes.slice(i, i + WRITE_BATCH))
    await new Promise((r) => setImmediate(r))
  }
  return { added, updated, missing }
}
