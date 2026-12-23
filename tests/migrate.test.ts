import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { getSchemaVersion, migrate, SchemaTooNewError } from '../src/main/db/migrate'
import { MIGRATIONS } from '../src/main/db/migrations'
import { insertTrack, memoryDb } from './helpers'

const tableNames = (db: Database.Database): string[] =>
  (
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as {
      name: string
    }[]
  ).map((r) => r.name)

describe('migrate', () => {
  it('DB baru → versi terbaru, semua tabel ada, artis sentinel ada', () => {
    const db = memoryDb()
    expect(getSchemaVersion(db)).toBe(MIGRATIONS.length)
    expect(tableNames(db)).toEqual(
      expect.arrayContaining([
        'library_folders',
        'artists',
        'albums',
        'tracks',
        'settings',
        'playlists',
        'playlist_tracks'
      ])
    )
    expect(db.prepare('SELECT id, name, name_norm FROM artists WHERE id = 1').get()).toEqual({
      id: 1,
      name: 'Unknown Artist',
      name_norm: ''
    })
  })

  it('dijalankan dua kali → tidak ada perubahan', () => {
    const db = memoryDb()
    expect(migrate(db)).toEqual({ from: MIGRATIONS.length, to: MIGRATIONS.length })
    expect(db.prepare('SELECT COUNT(*) AS n FROM artists').get()).toEqual({ n: 1 })
  })

  it('migrasi gagal di tengah → rollback penuh, user_version tidak berubah', () => {
    const db = new Database(':memory:')
    const broken = [
      ...MIGRATIONS,
      {
        version: MIGRATIONS.length + 1,
        name: 'broken',
        up: 'CREATE TABLE half_done (a); THIS IS NOT SQL;'
      }
    ]
    expect(() => migrate(db, broken)).toThrow()
    expect(getSchemaVersion(db)).toBe(MIGRATIONS.length)
    expect(tableNames(db)).not.toContain('half_done')
  })

  it('DB berversi lebih tinggi dari aplikasi → ditolak, DB tidak disentuh', () => {
    const db = new Database(':memory:')
    db.pragma(`user_version = ${MIGRATIONS.length + 5}`)
    expect(() => migrate(db)).toThrow(SchemaTooNewError)
    expect(tableNames(db)).toEqual([])
  })

  it('daftar migrasi yang tidak berurutan ditolak', () => {
    const db = new Database(':memory:')
    expect(() => migrate(db, [{ version: 2, name: 'x', up: '' }])).toThrow(/tidak berurutan/)
  })
})

describe('migrasi v2: playlist', () => {
  const setup = (): { db: Database.Database; t1: number; t2: number } => {
    const db = memoryDb()
    db.prepare("INSERT INTO library_folders (id, path, added_at) VALUES (1, 'C:/m', 1)").run()
    const t1 = insertTrack(db, 1)
    const t2 = insertTrack(db, 1)
    db.prepare(
      "INSERT INTO playlists (id, name, name_norm, created_at, updated_at) VALUES (1, 'Galau', 'galau', 1, 1)"
    ).run()
    const add = db.prepare(
      'INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (1, ?, ?, 1)'
    )
    add.run(t1, 0)
    add.run(t2, 1)
    return { db, t1, t2 }
  }
  const count = (db: Database.Database): number =>
    (db.prepare('SELECT COUNT(*) AS n FROM playlist_tracks').get() as { n: number }).n

  it('DB v1 berisi data → naik ke v2 tanpa kehilangan data', () => {
    const db = new Database(':memory:')
    migrate(db, MIGRATIONS.slice(0, 1))
    db.prepare("INSERT INTO library_folders (path, added_at) VALUES ('C:/m', 1)").run()
    expect(migrate(db)).toEqual({ from: 1, to: MIGRATIONS.length })
    expect(db.prepare('SELECT COUNT(*) AS n FROM library_folders').get()).toEqual({ n: 1 })
    expect(tableNames(db)).toEqual(expect.arrayContaining(['playlists', 'playlist_tracks']))
  })

  it('lagu yang sama dua kali di satu playlist ditolak', () => {
    const { db, t1 } = setup()
    expect(() =>
      db
        .prepare(
          'INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (1, ?, 2, 1)'
        )
        .run(t1)
    ).toThrow(/UNIQUE|PRIMARY KEY/)
  })

  it('lagu yang sama boleh ada di playlist berbeda', () => {
    const { db, t1 } = setup()
    db.prepare(
      "INSERT INTO playlists (id, name, name_norm, created_at, updated_at) VALUES (2, 'Kerja', 'kerja', 1, 1)"
    ).run()
    db.prepare(
      'INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (2, ?, 0, 1)'
    ).run(t1)
    expect(count(db)).toBe(3)
  })

  it('nama playlist (bentuk normal) harus unik', () => {
    const { db } = setup()
    expect(() =>
      db
        .prepare(
          "INSERT INTO playlists (name, name_norm, created_at, updated_at) VALUES ('GALAU', 'galau', 1, 1)"
        )
        .run()
    ).toThrow(/UNIQUE/)
  })

  it('playlist dihapus → isinya ikut terhapus, lagu tetap ada', () => {
    const { db } = setup()
    db.prepare('DELETE FROM playlists WHERE id = 1').run()
    expect(count(db)).toBe(0)
    expect(db.prepare('SELECT COUNT(*) AS n FROM tracks').get()).toEqual({ n: 2 })
  })

  it('lagu terhapus (folder dihapus) → hilang dari playlist', () => {
    const { db, t2 } = setup()
    db.prepare('DELETE FROM tracks WHERE id = ?').run(t2)
    expect(db.prepare('SELECT track_id FROM playlist_tracks').all()).not.toContainEqual({
      track_id: t2
    })
    expect(count(db)).toBe(1)
    db.prepare('DELETE FROM library_folders WHERE id = 1').run()
    expect(count(db)).toBe(0)
  })

  it('playlist / lagu fiktif ditolak', () => {
    const { db, t1 } = setup()
    const add = db.prepare(
      'INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, 0, 1)'
    )
    expect(() => add.run(999, t1)).toThrow(/FOREIGN KEY/)
    expect(() => add.run(1, 999)).toThrow(/FOREIGN KEY/)
  })
})

describe('koneksi', () => {
  it('foreign_keys aktif: folder_id fiktif ditolak', () => {
    const db = memoryDb()
    expect(() =>
      db
        .prepare(
          `INSERT INTO tracks (fingerprint, folder_id, path, file_name, file_size, file_mtime, title, added_at, updated_at)
           VALUES ('x', 999, 'C:/a.mp3', 'a.mp3', 1, 1, 'a', 1, 1)`
        )
        .run()
    ).toThrow(/FOREIGN KEY/)
  })

  it('FTS5 tersedia (dibutuhkan M1)', () => {
    const db = memoryDb()
    db.exec('CREATE VIRTUAL TABLE fts_probe USING fts5(x)')
    db.prepare('INSERT INTO fts_probe (x) VALUES (?)').run('hello world')
    expect(db.prepare("SELECT x FROM fts_probe WHERE fts_probe MATCH 'hell*'").all()).toEqual([
      { x: 'hello world' }
    ])
  })

  it('status lagu dibatasi CHECK', () => {
    const db = memoryDb()
    db.prepare("INSERT INTO library_folders (path, added_at) VALUES ('C:/m', 1)").run()
    expect(() =>
      db
        .prepare(
          `INSERT INTO tracks (fingerprint, folder_id, path, file_name, file_size, file_mtime, title, status, added_at, updated_at)
           VALUES ('x', 1, 'C:/a.mp3', 'a.mp3', 1, 1, 'a', 'gone', 1, 1)`
        )
        .run()
    ).toThrow(/CHECK/)
  })
})
