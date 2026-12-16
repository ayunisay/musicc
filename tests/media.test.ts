import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildFlac, buildMp3 } from '../scripts/gen-library'
import { contentTypeFor, parseRange, serveTrack } from '../src/main/media/serve'
import { fingerprintFile } from '../src/main/scanner/fingerprint'
import { readMeta } from '../src/main/scanner/meta'
import { scanFolder } from '../src/main/scanner/scan'
import { addFolder } from '../src/main/services/library'
import { parseTrackUrl, trackUrl } from '../src/shared/media'
import { memoryDb } from './helpers'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'musicc-media-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('URL media', () => {
  it('trackUrl ↔ parseTrackUrl', () => {
    expect(trackUrl(42)).toBe('musicc-media://track/42')
    expect(parseTrackUrl(trackUrl(42))).toBe(42)
    expect(parseTrackUrl('musicc-media://track/42/')).toBe(42)
  })

  it.each([
    'musicc-media://track/0',
    'musicc-media://track/-1',
    'musicc-media://track/abc',
    'musicc-media://track/1/2',
    'musicc-media://album/1',
    'musicc-media://track/C:/Windows/win.ini',
    'musicc-media://track/..%2F..%2Fsecret',
    'file:///C:/a.mp3',
    'bukan url'
  ])('menolak %s', (url) => {
    expect(parseTrackUrl(url)).toBeNull()
  })
})

describe('parseRange', () => {
  it.each([
    [null, 1000, null],
    ['bytes=0-', 1000, { start: 0, end: 999 }],
    ['bytes=100-199', 1000, { start: 100, end: 199 }],
    ['bytes=900-5000', 1000, { start: 900, end: 999 }],
    ['bytes=-100', 1000, { start: 900, end: 999 }],
    ['bytes=-5000', 1000, { start: 0, end: 999 }],
    ['bytes=0-0,5-9', 1000, { start: 0, end: 0 }],
    ['bytes=1000-', 1000, 'unsatisfiable'],
    ['bytes=500-100', 1000, 'unsatisfiable'],
    ['bytes=-0', 1000, 'unsatisfiable'],
    ['items=0-1', 1000, null],
    ['bytes=-', 1000, null]
  ] as const)('%s (size %i) → %j', (header, size, expected) => {
    expect(parseRange(header, size)).toEqual(expected)
  })
})

describe('serveTrack', () => {
  const setup = async (): Promise<{
    db: ReturnType<typeof memoryDb>
    id: number
    data: Buffer
    path: string
  }> => {
    const db = memoryDb()
    const path = join(root, 'lagu.mp3')
    const data = buildMp3({ title: 'Lagu' }, 1, 1)
    writeFileSync(path, data)
    const folder = addFolder(db, root, 1)
    await scanFolder(db, folder, {
      readMeta,
      fingerprint: fingerprintFile,
      fileExists: async () => false,
      now: () => 1
    })
    const id = db.prepare('SELECT id FROM tracks').pluck().get() as number
    return { db, id, data, path }
  }

  const req = (url: string, init: RequestInit = {}): Request => new Request(url, init)
  const bytes = async (r: Response): Promise<Buffer> => Buffer.from(await r.arrayBuffer())

  it('tanpa Range → 200 berisi seluruh file + header CORS', async () => {
    const { db, id, data } = await setup()
    const r = await serveTrack(db, req(trackUrl(id)))
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('audio/mpeg')
    expect(r.headers.get('accept-ranges')).toBe('bytes')
    expect(r.headers.get('access-control-allow-origin')).toBe('*')
    expect(Number(r.headers.get('content-length'))).toBe(data.length)
    expect((await bytes(r)).equals(data)).toBe(true)
  })

  it('dengan Range → 206 dan potongan byte yang tepat', async () => {
    const { db, id, data } = await setup()
    const r = await serveTrack(db, req(trackUrl(id), { headers: { Range: 'bytes=100-199' } }))
    expect(r.status).toBe(206)
    expect(r.headers.get('content-range')).toBe(`bytes 100-199/${data.length}`)
    expect(r.headers.get('content-length')).toBe('100')
    expect((await bytes(r)).equals(data.subarray(100, 200))).toBe(true)

    const tail = await serveTrack(db, req(trackUrl(id), { headers: { Range: 'bytes=-10' } }))
    expect((await bytes(tail)).equals(data.subarray(data.length - 10))).toBe(true)
  })

  it('Range di luar ukuran → 416', async () => {
    const { db, id, data } = await setup()
    const r = await serveTrack(
      db,
      req(trackUrl(id), { headers: { Range: `bytes=${data.length}-` } })
    )
    expect(r.status).toBe(416)
    expect(r.headers.get('content-range')).toBe(`bytes */${data.length}`)
  })

  it('HEAD → header tanpa body', async () => {
    const { db, id, data } = await setup()
    const r = await serveTrack(db, req(trackUrl(id), { method: 'HEAD' }))
    expect(r.status).toBe(200)
    expect(Number(r.headers.get('content-length'))).toBe(data.length)
    expect((await bytes(r)).length).toBe(0)
  })

  it('id tidak ada, lagu berstatus missing, atau file terhapus → 404; URL rusak → 400', async () => {
    const { db, id, path } = await setup()
    expect((await serveTrack(db, req(trackUrl(9999)))).status).toBe(404)
    expect((await serveTrack(db, req('musicc-media://track/abc'))).status).toBe(400)
    expect((await serveTrack(db, req(trackUrl(id), { method: 'POST' }))).status).toBe(405)

    rmSync(path)
    expect((await serveTrack(db, req(trackUrl(id)))).status).toBe(404)
    db.prepare("UPDATE tracks SET status = 'missing' WHERE id = ?").run(id)
    expect((await serveTrack(db, req(trackUrl(id)))).status).toBe(404)
  })

  it('content-type sesuai ekstensi', () => {
    expect(contentTypeFor('a.FLAC')).toBe('audio/flac')
    expect(contentTypeFor('a.m4a')).toBe('audio/mp4')
    expect(contentTypeFor('a.xyz')).toBe('application/octet-stream')
  })
})

describe('FLAC dari generator', () => {
  it('terbaca pemindai: tag Vorbis, durasi, codec', async () => {
    const db = memoryDb()
    writeFileSync(
      join(root, 'uji.flac'),
      buildFlac({ title: 'Uji FLAC', artist: 'Gen', album: 'Album F', track: 2, year: 2021 }, 2)
    )
    await scanFolder(db, addFolder(db, root, 1), {
      readMeta,
      fingerprint: fingerprintFile,
      fileExists: async () => false,
      now: () => 1
    })
    expect(
      db
        .prepare(
          `SELECT t.title, ar.name AS artist, t.track_no AS trackNo, t.year, t.codec, t.status,
                  t.duration_ms > 1900 AS longEnough
           FROM tracks t JOIN artists ar ON ar.id = t.artist_id`
        )
        .get()
    ).toEqual({
      title: 'Uji FLAC',
      artist: 'Gen',
      trackNo: 2,
      year: 2021,
      codec: 'FLAC',
      status: 'ok',
      longEnough: 1
    })
  })
})
