import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildAudio, buildId3, buildMp3, generateLibrary } from '../scripts/gen-library'
import type { DB } from '../src/main/db/connection'
import { fingerprintFile } from '../src/main/scanner/fingerprint'
import { LibraryScanner } from '../src/main/scanner/manager'
import { readMeta } from '../src/main/scanner/meta'
import { scanFolder } from '../src/main/scanner/scan'
import type { ScanDeps } from '../src/main/scanner/types'
import { addFolder, removeFolder } from '../src/main/services/library'
import { memoryDb } from './helpers'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'musicc-test-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const deps: ScanDeps = {
  readMeta,
  fingerprint: fingerprintFile,
  fileExists: async (p) => {
    try {
      const { access } = await import('fs/promises')
      await access(p)
      return true
    } catch {
      return false
    }
  },
  now: () => 1_700_000_000_000
}

function put(path: string, data: Buffer): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
  return path
}

const track = (db: DB, id: number): Record<string, unknown> =>
  db
    .prepare(
      `SELECT t.id, t.path, t.title, t.status, t.folder_id AS folderId, ar.name AS artist, al.title AS album
       FROM tracks t JOIN artists ar ON ar.id = t.artist_id LEFT JOIN albums al ON al.id = t.album_id
       WHERE t.id = ?`
    )
    .get(id) as Record<string, unknown>

const idByPath = (db: DB, path: string): number =>
  db.prepare('SELECT id FROM tracks WHERE path = ?').pluck().get(path) as number

const totalChanges = (db: DB): number =>
  db.prepare('SELECT total_changes()').pluck().get() as number

describe('fingerprint', () => {
  it('tetap sama saat tag ID3 diubah, berbeda untuk audio berbeda', async () => {
    const a = put(join(root, 'a.mp3'), buildMp3({ title: 'Satu' }, 1, 1))
    const b = put(
      join(root, 'b.mp3'),
      buildMp3({ title: 'Judul lain yang jauh lebih panjang', artist: 'X' }, 1, 1)
    )
    const c = put(join(root, 'c.mp3'), buildMp3({ title: 'Satu' }, 1, 2))
    const fp = (p: string): Promise<string> => fingerprintFile(p, statSync(p).size)

    expect(await fp(a)).toBe(await fp(b))
    expect(await fp(a)).not.toBe(await fp(c))
    expect(await fp(a)).toMatch(/^v1:[0-9a-f]{40}$/)
  })

  it('mengabaikan ID3v1 di akhir file dan blok metadata FLAC', async () => {
    const audio = buildAudio(1, 9)
    const id3v1 = Buffer.concat([Buffer.from('TAG', 'latin1'), Buffer.alloc(125, 0x41)])
    const plain = put(join(root, 'p.mp3'), audio)
    const withV1 = put(
      join(root, 'v1.mp3'),
      Buffer.concat([buildId3({ title: 'x' }), audio, id3v1])
    )

    const flacBlock = (last: boolean, len: number, fill: number): Buffer =>
      Buffer.concat([Buffer.from([last ? 0x84 : 0x04, 0, 0, len]), Buffer.alloc(len, fill)])
    const flacA = put(
      join(root, 'a.flac'),
      Buffer.concat([Buffer.from('fLaC'), flacBlock(true, 10, 1), audio])
    )
    const flacB = put(
      join(root, 'b.flac'),
      Buffer.concat([Buffer.from('fLaC'), flacBlock(false, 40, 7), flacBlock(true, 20, 2), audio])
    )

    const fp = (p: string): Promise<string> => fingerprintFile(p, statSync(p).size)
    expect(await fp(withV1)).toBe(await fp(plain))
    expect(await fp(flacA)).toBe(await fp(flacB))
  })
})

describe('scanFolder', () => {
  it('pemindaian awal pustaka hasil generator', async () => {
    const lib = join(root, 'lib')
    const summary = generateLibrary({ outDir: lib, count: 300, seed: 3 })
    const db = memoryDb()
    const folder = addFolder(db, lib, 1)

    const r = await scanFolder(db, folder, deps)
    expect(r.added).toHaveLength(summary.files)
    expect(r.errors).toBe(summary.corrupt)

    const count = (sql: string): number => db.prepare(sql).pluck().get() as number
    expect(count("SELECT COUNT(*) FROM tracks WHERE status = 'error'")).toBe(summary.corrupt)
    expect(count('SELECT COUNT(*) FROM tracks WHERE artist_id = 1')).toBe(
      summary.untagged + summary.corrupt
    )
    // Duplikat identik = lagu terpisah dengan fingerprint sama.
    expect(
      count(
        'SELECT COUNT(*) FROM (SELECT fingerprint FROM tracks GROUP BY fingerprint HAVING COUNT(*) > 1)'
      )
    ).toBe(summary.duplicates)
    // Album kompilasi: satu album di bawah "Various Artists" walau artis lagunya berbeda-beda.
    expect(
      count(
        "SELECT COUNT(*) FROM albums al JOIN artists ar ON ar.id = al.album_artist_id WHERE ar.name = 'Various Artists'"
      )
    ).toBeGreaterThan(0)
    expect(count("SELECT MIN(duration_ms) FROM tracks WHERE status = 'ok'")).toBeGreaterThan(900)
  })

  it('file tanpa tag → judul dari nama file, Unknown Artist; file rusak → status error', async () => {
    const db = memoryDb()
    const folder = addFolder(db, root, 1)
    const untagged = put(join(root, 'Lagu Tanpa Tag.mp3'), buildMp3({}, 1, 5))
    const broken = put(join(root, 'rusak.mp3'), Buffer.from('ini bukan audio'.repeat(100)))
    await scanFolder(db, folder, deps)

    expect(track(db, idByPath(db, untagged))).toMatchObject({
      title: 'Lagu Tanpa Tag',
      artist: 'Unknown Artist',
      status: 'ok'
    })
    expect(track(db, idByPath(db, broken))).toMatchObject({ title: 'rusak', status: 'error' })
  })

  it('pindai ulang tanpa perubahan → nol penulisan lagu', async () => {
    const lib = join(root, 'lib')
    const { files } = generateLibrary({ outDir: lib, count: 100, seed: 4 })
    const db = memoryDb()
    const folder = addFolder(db, lib, 1)
    await scanFolder(db, folder, deps)

    const before = totalChanges(db)
    const r = await scanFolder(db, folder, deps)
    expect(r).toMatchObject({ added: [], updated: [], missing: [], unchanged: files })
    expect(totalChanges(db) - before).toBe(1) // hanya library_folders.last_scanned_at
  })

  it('file dipindah (rename + pindah subfolder) → id tetap, path diperbarui', async () => {
    const db = memoryDb()
    const folder = addFolder(db, root, 1)
    const from = put(join(root, 'a', 'lagu.mp3'), buildMp3({ title: 'Pindah' }, 1, 11))
    await scanFolder(db, folder, deps)
    const id = idByPath(db, from)

    const to = join(root, 'b', 'c', 'nama baru.mp3')
    mkdirSync(dirname(to), { recursive: true })
    renameSync(from, to)
    const r = await scanFolder(db, folder, deps)

    expect(r).toMatchObject({ added: [], updated: [id], missing: [] })
    expect(track(db, id)).toMatchObject({ path: to, title: 'Pindah', status: 'ok' })
  })

  it('file dipindah SEKALIGUS tag-nya diedit → tetap dikenali sebagai lagu yang sama', async () => {
    const db = memoryDb()
    const folder = addFolder(db, root, 1)
    const from = put(join(root, 'lama.mp3'), buildMp3({ title: 'Judul Lama', artist: 'A' }, 1, 12))
    await scanFolder(db, folder, deps)
    const id = idByPath(db, from)

    rmSync(from)
    const to = put(join(root, 'baru.mp3'), buildMp3({ title: 'Judul Baru', artist: 'B' }, 1, 12))
    await scanFolder(db, folder, deps)

    expect(track(db, id)).toMatchObject({
      path: to,
      title: 'Judul Baru',
      artist: 'B',
      status: 'ok'
    })
    expect(db.prepare("SELECT COUNT(*) FROM artists WHERE name = 'A'").pluck().get()).toBe(0) // yatim dibersihkan
  })

  it('file dihapus → missing; muncul lagi di path sama → ok dengan id sama', async () => {
    const db = memoryDb()
    const folder = addFolder(db, root, 1)
    const p = put(join(root, 'x.mp3'), buildMp3({ title: 'X' }, 1, 13))
    const data = readFileSync(p)
    const { mtime } = statSync(p)
    await scanFolder(db, folder, deps)
    const id = idByPath(db, p)

    rmSync(p)
    expect((await scanFolder(db, folder, deps)).missing).toEqual([id])
    expect(track(db, id)).toMatchObject({ status: 'missing' })

    writeFileSync(p, data)
    utimesSync(p, mtime, mtime)
    expect((await scanFolder(db, folder, deps)).updated).toEqual([id])
    expect(track(db, id)).toMatchObject({ status: 'ok' })
  })

  it('tag diedit di path yang sama → dibaca ulang, id tetap', async () => {
    const db = memoryDb()
    const folder = addFolder(db, root, 1)
    const p = put(join(root, 'y.mp3'), buildMp3({ title: 'Sebelum' }, 1, 14))
    await scanFolder(db, folder, deps)
    const id = idByPath(db, p)

    writeFileSync(p, buildMp3({ title: 'Sesudah diedit', album: 'Album Baru' }, 1, 14))
    const r = await scanFolder(db, folder, deps)
    expect(r.updated).toEqual([id])
    expect(track(db, id)).toMatchObject({ title: 'Sesudah diedit', album: 'Album Baru' })
  })

  it('dipindah ke folder pustaka lain → id tetap walau folder tujuan dipindai lebih dulu', async () => {
    const db = memoryDb()
    const fa = addFolder(db, join(root, 'A'), 1)
    const fb = addFolder(db, join(root, 'B'), 1)
    mkdirSync(fb.path, { recursive: true })
    const from = put(join(fa.path, 'z.mp3'), buildMp3({ title: 'Z' }, 1, 15))
    await scanFolder(db, fa, deps)
    const id = idByPath(db, from)

    const to = join(fb.path, 'z.mp3')
    renameSync(from, to)
    await scanFolder(db, fb, deps) // folder tujuan dulu
    const ra = await scanFolder(db, fa, deps)

    expect(ra.missing).toEqual([])
    expect(track(db, id)).toMatchObject({ path: to, folderId: fb.id, status: 'ok' })
    expect(db.prepare('SELECT COUNT(*) FROM tracks').pluck().get()).toBe(1)
  })

  it('folder akar hilang → semua lagu missing (tidak dihapus)', async () => {
    const db = memoryDb()
    const lib = join(root, 'usb')
    const folder = addFolder(db, lib, 1)
    put(join(lib, '1.mp3'), buildMp3({ title: '1' }, 1, 16))
    put(join(lib, '2.mp3'), buildMp3({ title: '2' }, 1, 17))
    await scanFolder(db, folder, deps)

    rmSync(lib, { recursive: true })
    expect((await scanFolder(db, folder, deps)).missing).toHaveLength(2)
    expect(db.prepare("SELECT COUNT(*) FROM tracks WHERE status = 'missing'").pluck().get()).toBe(2)
  })

  it('hapus folder pustaka → artis & album yatim ikut dibersihkan', async () => {
    const db = memoryDb()
    const folder = addFolder(db, root, 1)
    put(join(root, 'q.mp3'), buildMp3({ title: 'Q', artist: 'Artis Q', album: 'Album Q' }, 1, 18))
    await scanFolder(db, folder, deps)

    removeFolder(db, { folderId: folder.id })
    expect(db.prepare('SELECT COUNT(*) FROM albums').pluck().get()).toBe(0)
    expect(db.prepare('SELECT COUNT(*) FROM artists').pluck().get()).toBe(1) // tinggal sentinel
  })
})

describe('LibraryScanner', () => {
  it('permintaan ganda saat sedang memindai digabung; event changed dikirim', async () => {
    const db = memoryDb()
    const folder = addFolder(db, root, 1)
    put(join(root, 'k.mp3'), buildMp3({ title: 'K' }, 1, 19))

    const events: string[] = []
    const scanner = new LibraryScanner(db, {
      emit: (ch, p) =>
        events.push(
          ch === 'library:scanProgress' ? `progress:${(p as { phase: string }).phase}` : ch
        ),
      watch: null
    })

    await Promise.all([scanner.scan(folder.id), scanner.scan(folder.id), scanner.scan(folder.id)])
    const runs = events.filter((e) => e === 'progress:done').length
    expect(runs).toBeGreaterThanOrEqual(1)
    expect(runs).toBeLessThanOrEqual(2)
    expect(events.filter((e) => e === 'library:changed')).toHaveLength(1) // pemindaian kedua tanpa perubahan
    await scanner.dispose()
  })

  it('perubahan dari watcher memicu pindai ulang setelah jeda tenang', async () => {
    const db = memoryDb()
    addFolder(db, root, 1)
    let trigger: () => void = () => {}
    const changed: unknown[] = []
    const scanner = new LibraryScanner(db, {
      emit: (ch, p) => ch === 'library:changed' && changed.push(p),
      watch: (_path, onChange) => {
        trigger = onChange
        return { close: () => {} }
      },
      debounceMs: 20
    })
    await scanner.start()

    put(join(root, 'w.mp3'), buildMp3({ title: 'W' }, 1, 20))
    trigger()
    trigger()
    await new Promise((r) => setTimeout(r, 300))
    expect(changed).toHaveLength(1)
    expect(db.prepare('SELECT COUNT(*) FROM tracks').pluck().get()).toBe(1)
    await scanner.dispose()
  })
})
