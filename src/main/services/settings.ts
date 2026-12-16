import type { DB } from '../db/connection'

// Penyimpanan key → JSON di tabel `settings`.

export function getSetting(db: DB, key: string): unknown {
  const raw = db.prepare('SELECT value FROM settings WHERE key = ?').pluck().get(key) as
    string | undefined
  if (raw === undefined) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined // nilai rusak diperlakukan seperti tidak ada
  }
}

export function setSetting(db: DB, key: string, value: unknown): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(value))
}
