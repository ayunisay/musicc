import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { getSchemaVersion, migrate, SchemaTooNewError } from '../src/main/db/migrate'
import { MIGRATIONS } from '../src/main/db/migrations'
import { memoryDb } from './helpers'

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
      expect.arrayContaining(['library_folders', 'artists', 'albums', 'tracks', 'settings'])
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
