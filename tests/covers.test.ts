import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildPng, generateLibrary } from '../scripts/gen-library'
import {
  fsCoverStore,
  readFolderImage,
  resetNoCover,
  updateCovers,
  type CoverDeps,
  type CoverStore
} from '../src/main/covers/covers'
import { serveCover, serveMedia } from '../src/main/media/serve'
import { fingerprintFile } from '../src/main/scanner/fingerprint'
import { readMeta, readPicture } from '../src/main/scanner/meta'
import { scanFolder } from '../src/main/scanner/scan'
import { addFolder } from '../src/main/services/library'
import { coverUrl, parseCoverUrl } from '../src/shared/media'
import { insertTrack, memoryDb } from './helpers'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'musicc-covers-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function memoryStore(): CoverStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>()
  return {
    files,
    write: async (n, d) => void files.set(n, d),
    remove: async (n) => void files.delete(n),
    list: async () => [...files.keys()]
  }
}

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s)

describe('URL cover', () => {
  it('coverUrl ↔ parseCoverUrl', () => {
    const url = coverUrl(7, '7-abcdef0123.jpg')
    expect(url).toBe('musicc-media://cover/7?k=7-abcdef0123.jpg')
    expect(parseCoverUrl(url)).toBe(7)
    expect(parseCoverUrl('musicc-media://track/7')).toBeNull()
    expect(parseCoverUrl('musicc-media://cover/../x')).toBeNull()
  })
})

describe('updateCovers', () => {
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tipe fixture diinferensi
  function setup() {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const album = (title: string): number =>
      Number(
        db
          .prepare('INSERT INTO albums (title, title_norm, album_artist_id) VALUES (?, ?, 1)')
          .run(title, title).lastInsertRowid
      )
    const embedded = album('embedded')
    const folderImg = album('folder')
    const none = album('none')
    const unsupported = album('unsupported')
    const onlyMissing = album('only-missing')
    const tEmb = insertTrack(db, folder.id, { albumId: embedded })
    insertTrack(db, folder.id, { albumId: folderImg })
    const tNone = insertTrack(db, folder.id, { albumId: none })
    const tUns = insertTrack(db, folder.id, { albumId: unsupported })
    insertTrack(db, folder.id, { albumId: onlyMissing, status: 'missing' })
    const pathOf = (id: number): string =>
      db.prepare('SELECT path FROM tracks WHERE id = ?').pluck().get(id) as string
    const pictures = new Map([
      [pathOf(tEmb), bytes('img:embedded')],
      [pathOf(tUns), bytes('webp')] // format yang tidak bisa dibaca makeThumb
    ])
    const store = memoryStore()
    const deps: CoverDeps = {
      readPicture: async (p) => pictures.get(p) ?? null,
      readFolderImage: async () => null,
      makeThumb: (img) =>
        new TextDecoder().decode(img).startsWith('img:') ? bytes('thumb') : null,
      store
    }
    return { db, folder, embedded, folderImg, none, unsupported, onlyMissing, tNone, deps, store }
  }

  const coverOf = (db: ReturnType<typeof memoryDb>, id: number): unknown =>
    db.prepare('SELECT cover_path FROM albums WHERE id = ?').pluck().get(id)

  it('membuat thumbnail, menandai album tanpa cover, melewati album tanpa lagu yang terbaca', async () => {
    const s = setup()
    // folder image hanya untuk album 'folder' (path track kedua)
    s.deps.readFolderImage = async () => null
    const r = await updateCovers(s.db, s.deps)
    expect(coverOf(s.db, s.embedded)).toMatch(new RegExp(`^${s.embedded}-[0-9a-f]{10}\\.jpg$`))
    expect(coverOf(s.db, s.none)).toBe('')
    expect(coverOf(s.db, s.unsupported)).toBe('') // format tidak didukung → tanpa cover
    expect(coverOf(s.db, s.onlyMissing)).toBeNull() // dicek lagi nanti
    expect(r.created).toBe(1)
    expect([...s.store.files.keys()]).toEqual([coverOf(s.db, s.embedded)])

    // Pemanggilan kedua tidak mengerjakan apa-apa lagi
    const again = await updateCovers(s.db, s.deps)
    expect(again.changed).toEqual([])
  })

  it('gambar di folder dipakai bila tag tidak punya cover', async () => {
    const s = setup()
    s.deps.readFolderImage = async () => bytes('img:folder')
    await updateCovers(s.db, s.deps)
    expect(coverOf(s.db, s.folderImg)).toMatch(/\.jpg$/)
    expect(coverOf(s.db, s.none)).toMatch(/\.jpg$/) // folder yang sama dipakai bersama di fixture
  })

  it('resetNoCover: album "tanpa cover" dicek ulang saat lagunya berubah', async () => {
    const s = setup()
    await updateCovers(s.db, s.deps)
    expect(coverOf(s.db, s.none)).toBe('')
    expect(resetNoCover(s.db, [s.tNone])).toBe(1)
    expect(coverOf(s.db, s.none)).toBeNull()
  })

  it('file thumbnail yatim dihapus; file lain di folder tidak disentuh', async () => {
    const s = setup()
    await updateCovers(s.db, s.deps)
    await s.store.write('catatan.txt', bytes('x'))
    s.db.prepare('DELETE FROM tracks WHERE album_id = ?').run(s.embedded)
    s.db.prepare('DELETE FROM albums WHERE id = ?').run(s.embedded)
    const r = await updateCovers(s.db, s.deps)
    expect(r.removedFiles).toBe(1)
    expect([...s.store.files.keys()]).toEqual(['catatan.txt'])
  })

  it('berhenti saat dibatalkan', async () => {
    const s = setup()
    const r = await updateCovers(s.db, s.deps, { isCancelled: () => true })
    expect(r.changed).toEqual([])
    expect(coverOf(s.db, s.embedded)).toBeNull()
  })
})

describe('cover dari pustaka hasil generator (music-metadata sungguhan)', () => {
  it('cover tertanam & cover.png terbaca, album tanpa cover ditandai', async () => {
    const lib = join(root, 'lib')
    const summary = generateLibrary({ outDir: lib, count: 60, seed: 3 })
    expect(summary.coversEmbedded).toBeGreaterThan(0)
    expect(summary.coversFolder).toBeGreaterThan(0)

    const db = memoryDb()
    await scanFolder(db, addFolder(db, lib, 1), {
      readMeta,
      fingerprint: fingerprintFile,
      fileExists: async () => false,
      now: () => 1
    })
    const seen: Uint8Array[] = []
    const store = fsCoverStore(join(root, 'covers'))
    const r = await updateCovers(db, {
      readPicture,
      readFolderImage,
      makeThumb: (img) => (seen.push(img), img), // tanpa Electron: "thumbnail" = gambar asli
      store
    })
    expect(r.created).toBe(summary.coversEmbedded + summary.coversFolder)
    expect(r.none).toBe(summary.albums - r.created)
    // Semua gambar yang terbaca adalah PNG utuh
    for (const img of seen)
      expect(Buffer.from(img.subarray(0, 4)).toString('latin1')).toBe('\x89PNG')
    expect(readdirSync(join(root, 'covers'))).toHaveLength(r.created)

    // Disajikan lewat protokol
    const withCover = db
      .prepare("SELECT id, cover_path AS k FROM albums WHERE cover_path <> '' LIMIT 1")
      .get() as { id: number; k: string }
    const res = await serveMedia(
      db,
      join(root, 'covers'),
      new Request(coverUrl(withCover.id, withCover.k))
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0)
  })
})

describe('serveCover', () => {
  it('400 / 404 / 405', async () => {
    const db = memoryDb()
    const dir = join(root, 'covers')
    db.prepare(
      "INSERT INTO albums (title, title_norm, album_artist_id, cover_path) VALUES ('a','a',1,'')"
    ).run()
    db.prepare(
      "INSERT INTO albums (title, title_norm, album_artist_id, cover_path) VALUES ('b','b',1,'2-0123456789.jpg')"
    ).run()
    db.prepare(
      "INSERT INTO albums (title, title_norm, album_artist_id, cover_path) VALUES ('c','c',1,'..\\..\\secret.jpg')"
    ).run()
    const get = (url: string, method = 'GET'): Promise<Response> =>
      serveCover(db, dir, new Request(url, { method }))
    expect((await get('musicc-media://cover/x')).status).toBe(400)
    expect((await get('musicc-media://cover/1')).status).toBe(404) // tanpa cover
    expect((await get('musicc-media://cover/2')).status).toBe(404) // file belum ada
    expect((await get('musicc-media://cover/3')).status).toBe(404) // nama tidak sesuai pola
    expect((await get('musicc-media://cover/99')).status).toBe(404)
    expect((await get('musicc-media://cover/1', 'POST')).status).toBe(405)

    writeFileSync(join(root, 'x.png'), buildPng(2, 2, [1, 2, 3]))
    expect((await serveMedia(db, dir, new Request('musicc-media://lain/1'))).status).toBe(404)
  })
})
