import Database from 'better-sqlite3'
import { migrate } from './migrate'

export type DB = Database.Database

/** Membuka DB, memasang pragma, dan menjalankan migrasi. Gagal → koneksi ditutup, error dilempar. */
export function openDatabase(filename: string): DB {
  const db = new Database(filename)
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.pragma('synchronous = NORMAL')
    migrate(db)
    return db
  } catch (err) {
    db.close()
    throw err
  }
}
