import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildMp3 } from '../scripts/gen-library'
import type { DB } from '../src/main/db/connection'
import { migrate } from '../src/main/db/migrate'
import { MIGRATIONS } from '../src/main/db/migrations'
import { AppError } from '../src/main/errors'
import { fingerprintFile } from '../src/main/scanner/fingerprint'
import { readMeta } from '../src/main/scanner/meta'
import { scanFolder } from '../src/main/scanner/scan'
import type { ScanDeps } from '../src/main/scanner/types'
import { addFolder, removeFolder } from '../src/main/services/library'
import {
  getLoudness,
  getNormalize,
  listPendingLoudness,
  loudnessStats,
  saveLoudness,
  setNormalize
} from '../src/main/services/loudness'
import { LOUDNESS_VERSION } from '../src/shared/loudness'
import { insertTrack, memoryDb } from './helpers'

const expectCode = (fn: () => unknown, code: string): void => {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).code).toBe(code)
    return
  }
  throw new Error(`diharapkan melempar ${code}`)
}

const fp = (db: DB, id: number): string =>
  db.prepare('SELECT fingerprint FROM tracks WHERE id = ?').pluck().get(id) as string

const pendingIds = (db: DB): number[] => listPendingLoudness(db, { limit: 100 }).map((p) => p.id)

describe('layanan loudness', () => {
  it('lagu baru masuk daftar pending; setelah disimpan hilang dari daftar', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const a = insertTrack(db, folder.id)
    const b = insertTrack(db, folder.id)
    expect(listPendingLoudness(db, { limit: 100 })).toEqual([
      { id: a, fingerprint: fp(db, a), durationMs: 180_000 },
      { id: b, fingerprint: fp(db, b), durationMs: 180_000 }
    ])

    expect(
      saveLoudness(db, { trackId: a, fingerprint: fp(db, a), lufs: -9.5, peak: 0.98 })
    ).toEqual({ saved: true })
    expect(pendingIds(db)).toEqual([b])
    expect(getLoudness(db, { trackId: a })).toEqual({ lufs: -9.5, peak: 0.98 })
    expect(getLoudness(db, { trackId: b })).toEqual({ lufs: null, peak: null })
  })

  it('limit dipatuhi; lagu missing / error tidak ikut', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const ok = [insertTrack(db, folder.id), insertTrack(db, folder.id), insertTrack(db, folder.id)]
    insertTrack(db, folder.id, { status: 'missing' })
    insertTrack(db, folder.id, { status: 'error' })
    expect(listPendingLoudness(db, { limit: 2 }).map((p) => p.id)).toEqual(ok.slice(0, 2))
    expect(pendingIds(db)).toEqual(ok)
  })

  it('gagal / hening (lufs null) ditandai selesai, tidak dicoba ulang, peak ikut null', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const id = insertTrack(db, folder.id)
    saveLoudness(db, { trackId: id, fingerprint: fp(db, id), lufs: null, peak: 0.5 })
    expect(pendingIds(db)).toEqual([])
    expect(getLoudness(db, { trackId: id })).toEqual({ lufs: null, peak: null })
    expect(loudnessStats(db)).toEqual({ total: 1, done: 1, failed: 1 })
  })

  it('fingerprint sudah berubah → tidak disimpan', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const id = insertTrack(db, folder.id)
    expect(saveLoudness(db, { trackId: id, fingerprint: 'lama', lufs: -10, peak: 1 })).toEqual({
      saved: false
    })
    expect(saveLoudness(db, { trackId: 9999, fingerprint: 'x', lufs: -10, peak: 1 })).toEqual({
      saved: false
    })
    expect(pendingIds(db)).toEqual([id])
  })

  it('hasil versi algoritma lama dianalisis ulang dan tidak dipakai', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const id = insertTrack(db, folder.id)
    db.prepare(
      'UPDATE tracks SET loudness_lufs = -10, loudness_peak = 1, loudness_ver = ? WHERE id = ?'
    ).run(LOUDNESS_VERSION - 1, id)
    expect(pendingIds(db)).toEqual([id])
    expect(getLoudness(db, { trackId: id })).toEqual({ lufs: null, peak: null })
    expect(loudnessStats(db)).toEqual({ total: 1, done: 0, failed: 0 })
  })

  it('statistik: total = lagu ok, done termasuk yang gagal', () => {
    const db = memoryDb()
    expect(loudnessStats(db)).toEqual({ total: 0, done: 0, failed: 0 })
    const folder = addFolder(db, 'C:/music', 1)
    const [a, b] = [insertTrack(db, folder.id), insertTrack(db, folder.id)]
    insertTrack(db, folder.id)
    insertTrack(db, folder.id, { status: 'missing' })
    saveLoudness(db, { trackId: a, fingerprint: fp(db, a), lufs: -12, peak: 0.9 })
    saveLoudness(db, { trackId: b, fingerprint: fp(db, b), lufs: null, peak: null })
    expect(loudnessStats(db)).toEqual({ total: 3, done: 2, failed: 1 })
  })

  it('validasi input', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const id = insertTrack(db, folder.id)
    const f = fp(db, id)
    expectCode(() => listPendingLoudness(db, { limit: 0 }), 'INVALID_INPUT')
    expectCode(() => listPendingLoudness(db, { limit: 101 }), 'INVALID_INPUT')
    expectCode(() => listPendingLoudness(db, null), 'INVALID_INPUT')
    expectCode(
      () => saveLoudness(db, { trackId: id, fingerprint: f, lufs: NaN, peak: 1 }),
      'INVALID_INPUT'
    )
    expectCode(
      () => saveLoudness(db, { trackId: id, fingerprint: f, lufs: -10, peak: -1 }),
      'INVALID_INPUT'
    )
    expectCode(
      () => saveLoudness(db, { trackId: id, fingerprint: f, lufs: '-10', peak: 1 }),
      'INVALID_INPUT'
    )
    expectCode(
      () => saveLoudness(db, { trackId: id, fingerprint: 5, lufs: -10, peak: 1 }),
      'INVALID_INPUT'
    )
    expectCode(() => getLoudness(db, { trackId: 0 }), 'INVALID_INPUT')
    expectCode(() => setNormalize(db, { enabled: 'ya' }), 'INVALID_INPUT')
  })

  it('sakelar normalisasi: bawaan aktif, tersimpan', () => {
    const db = memoryDb()
    expect(getNormalize(db)).toBe(true)
    expect(setNormalize(db, { enabled: false })).toBe(false)
    expect(getNormalize(db)).toBe(false)
    setNormalize(db, { enabled: true })
    expect(getNormalize(db)).toBe(true)
  })

  it('hapus folder pustaka → lagu dan hasilnya ikut hilang', () => {
    const db = memoryDb()
    const folder = addFolder(db, 'C:/music', 1)
    const id = insertTrack(db, folder.id)
    saveLoudness(db, { trackId: id, fingerprint: fp(db, id), lufs: -11, peak: 0.7 })
    removeFolder(db, { folderId: folder.id })
    expect(loudnessStats(db)).toEqual({ total: 0, done: 0, failed: 0 })
  })

  it('migrasi v3 → v4 menambah kolom; lagu lama jadi pending', () => {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    migrate(db, MIGRATIONS.slice(0, 3))
    const folder = addFolder(db, 'C:/music', 1)
    const id = insertTrack(db, folder.id, { title: 'Lama' })
    expect(migrate(db)).toEqual({ from: 3, to: MIGRATIONS.length })
    expect(pendingIds(db)).toEqual([id])
    expect(db.prepare('SELECT title FROM tracks WHERE id = ?').pluck().get(id)).toBe('Lama')
  })
})

describe('scanner dan hasil loudness', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'musicc-loud-'))
  })
  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  const deps: ScanDeps = {
    readMeta,
    fingerprint: fingerprintFile,
    fileExists: async () => true,
    now: () => 1_700_000_000_000
  }

  async function analyzedTrack(): Promise<{
    db: DB
    folder: { id: number; path: string }
    id: number
    p: string
  }> {
    const db = memoryDb()
    const folder = addFolder(db, root, 1)
    const p = join(root, 'lagu.mp3')
    writeFileSync(p, buildMp3({ title: 'Lagu' }, 1, 21))
    await scanFolder(db, folder, deps)
    const id = db.prepare('SELECT id FROM tracks WHERE path = ?').pluck().get(p) as number
    saveLoudness(db, { trackId: id, fingerprint: fp(db, id), lufs: -8, peak: 1 })
    return { db, folder, id, p }
  }

  it('tag diedit (audio sama) → hasil tetap dipakai', async () => {
    const { db, folder, id, p } = await analyzedTrack()
    writeFileSync(p, buildMp3({ title: 'Judul baru yang lebih panjang', artist: 'X' }, 1, 21))
    const r = await scanFolder(db, folder, deps)
    expect(r.updated).toEqual([id])
    expect(getLoudness(db, { trackId: id })).toEqual({ lufs: -8, peak: 1 })
  })

  it('audio diganti di path yang sama → hasil dihapus, lagu dianalisis ulang', async () => {
    const { db, folder, id, p } = await analyzedTrack()
    writeFileSync(p, buildMp3({ title: 'Lagu' }, 2, 22))
    const r = await scanFolder(db, folder, deps)
    expect(r.updated).toEqual([id])
    expect(getLoudness(db, { trackId: id })).toEqual({ lufs: null, peak: null })
    expect(pendingIds(db)).toEqual([id])
  })
})
