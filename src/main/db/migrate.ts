import type Database from 'better-sqlite3'
import { MIGRATIONS, type Migration } from './migrations'

export class SchemaTooNewError extends Error {
  constructor(dbVersion: number, appVersion: number) {
    super(
      `Database berversi skema ${dbVersion}, sedangkan aplikasi ini hanya mengenal sampai ${appVersion}. ` +
        'Kemungkinan database dibuat oleh versi aplikasi yang lebih baru.'
    )
    this.name = 'SchemaTooNewError'
  }
}

export function getSchemaVersion(db: Database.Database): number {
  return db.pragma('user_version', { simple: true }) as number
}

function assertSequential(migrations: readonly Migration[]): void {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new Error(
        `Migrasi tidak berurutan: indeks ${i} bernomor ${m.version}, seharusnya ${i + 1}`
      )
    }
  })
}

/**
 * Menjalankan migrasi yang belum diterapkan. Tiap migrasi + update `user_version`
 * berada dalam satu transaksi: gagal → rollback penuh, error dilempar ulang.
 */
export function migrate(
  db: Database.Database,
  migrations: readonly Migration[] = MIGRATIONS
): { from: number; to: number } {
  assertSequential(migrations)
  const from = getSchemaVersion(db)
  const latest = migrations.length

  if (from > latest) throw new SchemaTooNewError(from, latest)

  for (const m of migrations.slice(from)) {
    db.transaction(() => {
      db.exec(m.up)
      db.pragma(`user_version = ${m.version}`)
    })()
  }

  return { from, to: getSchemaVersion(db) }
}
