import { describe, expect, it } from 'vitest'
import { isEventChannel, isInvokeChannel, type MusiccApi } from '../src/shared/ipc-contract'
import { AppError } from '../src/main/errors'
import { toResult } from '../src/main/ipc/result'
import { memoryDb } from './helpers'

describe('allowlist channel', () => {
  it('channel di kontrak diterima', () => {
    expect(isInvokeChannel('tracks:list')).toBe(true)
    expect(isEventChannel('library:changed')).toBe(true)
  })

  it.each(['nope:x', 'toString', '__proto__', 'constructor', '', 42, null])('menolak %j', (ch) => {
    expect(isInvokeChannel(ch)).toBe(false)
    expect(isEventChannel(ch)).toBe(false)
  })
})

describe('toResult', () => {
  it('sukses → ok: true', async () => {
    expect(await toResult(() => 5)).toEqual({ ok: true, data: 5 })
  })

  it('AppError → kodenya diteruskan', async () => {
    expect(
      await toResult(() => {
        throw new AppError('NOT_FOUND', 'tidak ada')
      })
    ).toEqual({ ok: false, error: { code: 'NOT_FOUND', message: 'tidak ada' } })
  })

  it('error SQLite → DB_ERROR', async () => {
    const db = memoryDb()
    const r = await toResult(() => db.exec('SELECT * FROM tabel_tidak_ada'))
    expect(r).toMatchObject({ ok: false, error: { code: 'DB_ERROR' } })
  })

  it('error lain → INTERNAL', async () => {
    const r = await toResult(async () => {
      throw new Error('boom')
    })
    expect(r).toEqual({ ok: false, error: { code: 'INTERNAL', message: 'boom' } })
  })
})

// Tes tingkat tipe: fungsi ini tidak pernah dijalankan, tetapi `npm run typecheck`
// gagal kalau salah satu baris @ts-expect-error ternyata BUKAN error.
export function _typeLevelContractChecks(api: MusiccApi): void {
  void api.invoke('app:ping')
  void api.invoke('tracks:list', { offset: 0, limit: 10, sort: 'title', dir: 'asc' })
  // @ts-expect-error channel di luar kontrak
  void api.invoke('nope:x')
  // @ts-expect-error req wajib untuk tracks:list
  void api.invoke('tracks:list')
  // @ts-expect-error req salah bentuk
  void api.invoke('tracks:list', { offset: 0 })
  // @ts-expect-error channel void tidak menerima argumen
  void api.invoke('app:ping', {})
  // @ts-expect-error event di luar kontrak
  api.on('nope:x', () => {})
}
