import Database from 'better-sqlite3'
import type { AppErrorPayload, Result } from '../../shared/ipc-contract'
import { AppError } from '../errors'

export function toErrorPayload(err: unknown): AppErrorPayload {
  if (err instanceof AppError) return { code: err.code, message: err.message }
  if (err instanceof Database.SqliteError) return { code: 'DB_ERROR', message: err.message }
  return { code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) }
}

/** Membungkus handler supaya selalu mengembalikan envelope Result, tidak pernah throw. */
export async function toResult<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (err) {
    if (!(err instanceof AppError)) console.error('[ipc] error tak terduga:', err)
    return { ok: false, error: toErrorPayload(err) }
  }
}
