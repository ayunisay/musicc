import { access } from 'fs/promises'
import type { DB } from '../db/connection'
import type { EventContract } from '../../shared/ipc-contract'
import type { LibraryFolder } from '../../shared/types'
import { fingerprintFile } from './fingerprint'
import { readMeta } from './meta'
import { scanFolder } from './scan'
import type { ScanDeps, ScanResult } from './types'

type Emit = <K extends keyof EventContract>(channel: K, payload: EventContract[K]) => void

export interface Watcher {
  close(): Promise<void> | void
}
export type WatchFactory = (path: string, onChange: () => void) => Watcher

export interface ScannerOptions {
  emit: Emit
  /** null = tanpa pemantauan folder (dipakai di tes). */
  watch: WatchFactory | null
  /** Jeda tenang setelah perubahan terakhir sebelum memindai ulang. */
  debounceMs?: number
  deps?: Partial<ScanDeps>
  /**
   * Dijalankan setelah setiap pemindaian folder, masih di dalam antrean pemindai
   * (jadi dispose() ikut menunggunya). Dipakai untuk membuat thumbnail cover.
   */
  afterScan?: (result: ScanResult, isCancelled: () => boolean) => Promise<void>
}

const fileExists = (p: string): Promise<boolean> =>
  access(p).then(
    () => true,
    () => false
  )

/**
 * Menjalankan pemindaian satu per satu (antrean global), menggabungkan permintaan ganda
 * untuk folder yang sama, dan memicu pindai ulang saat folder berubah di disk.
 */
export class LibraryScanner {
  private readonly queue: number[] = []
  private readonly waiters = new Map<number, (() => void)[]>()
  private readonly watchers = new Map<number, Watcher>()
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>()
  private running = false
  private current: Promise<unknown> | null = null
  private disposed = false
  private readonly deps: Omit<ScanDeps, 'onProgress'>
  private readonly db: DB
  private readonly opts: ScannerOptions

  constructor(db: DB, opts: ScannerOptions) {
    this.db = db
    this.opts = opts
    this.deps = {
      readMeta,
      fingerprint: fingerprintFile,
      fileExists,
      now: Date.now,
      ...opts.deps
    }
  }

  private folders(): LibraryFolder[] {
    return this.db
      .prepare(
        'SELECT id, path, added_at AS addedAt, last_scanned_at AS lastScannedAt FROM library_folders'
      )
      .all() as LibraryFolder[]
  }

  /** Dipanggil saat app start: pantau semua folder lalu pindai semuanya. */
  start(): Promise<void> {
    const folders = this.folders()
    for (const f of folders) this.watchFolder(f)
    return Promise.all(folders.map((f) => this.scan(f.id))).then(() => undefined)
  }

  /** Folder baru ditambahkan: pantau + pindai. */
  addFolder(folder: LibraryFolder): Promise<void> {
    this.watchFolder(folder)
    return this.scan(folder.id)
  }

  async removeFolder(folderId: number): Promise<void> {
    clearTimeout(this.timers.get(folderId))
    this.timers.delete(folderId)
    const idx = this.queue.indexOf(folderId)
    if (idx >= 0) this.queue.splice(idx, 1)
    this.resolveWaiters(folderId)
    await this.watchers.get(folderId)?.close()
    this.watchers.delete(folderId)
  }

  /** Antrekan pemindaian. Folder yang sudah antre tidak diantrekan dua kali. */
  scan(folderId?: number): Promise<void> {
    const ids = folderId === undefined ? this.folders().map((f) => f.id) : [folderId]
    const done = ids.map(
      (id) =>
        new Promise<void>((resolve) => {
          if (!this.queue.includes(id)) this.queue.push(id)
          this.waiters.set(id, [...(this.waiters.get(id) ?? []), resolve])
        })
    )
    void this.pump()
    return Promise.all(done).then(() => undefined)
  }

  async dispose(): Promise<void> {
    this.disposed = true
    for (const t of this.timers.values()) clearTimeout(t)
    await this.current?.catch(() => undefined) // tunggu pemindaian yang sedang berjalan
    await Promise.all([...this.watchers.values()].map((w) => w.close()))
    this.watchers.clear()
    for (const id of [...this.waiters.keys()]) this.resolveWaiters(id)
  }

  private watchFolder(folder: LibraryFolder): void {
    if (!this.opts.watch || this.watchers.has(folder.id)) return
    const debounceMs = this.opts.debounceMs ?? 1500
    const watcher = this.opts.watch(folder.path, () => {
      clearTimeout(this.timers.get(folder.id))
      this.timers.set(
        folder.id,
        setTimeout(() => {
          this.timers.delete(folder.id)
          void this.scan(folder.id)
        }, debounceMs)
      )
    })
    this.watchers.set(folder.id, watcher)
  }

  private resolveWaiters(folderId: number): void {
    const ws = this.waiters.get(folderId) ?? []
    this.waiters.delete(folderId)
    ws.forEach((w) => w())
  }

  private async pump(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length > 0 && !this.disposed) {
        const folderId = this.queue.shift()!
        // Waiter diambil SEBELUM memindai: permintaan yang datang selama pemindaian
        // berjalan akan mengantrekan pemindaian berikutnya (perubahan tidak terlewat).
        const ws = this.waiters.get(folderId) ?? []
        this.waiters.delete(folderId)
        try {
          this.current = this.runOne(folderId)
          await this.current
        } catch (err) {
          console.error(`[scanner] folder ${folderId} gagal dipindai:`, err)
        } finally {
          this.current = null
          ws.forEach((w) => w())
        }
      }
    } finally {
      this.running = false
    }
  }

  private async runOne(folderId: number): Promise<ScanResult | null> {
    const folder = this.folders().find((f) => f.id === folderId)
    if (!folder) return null // sudah dihapus

    const result = await scanFolder(this.db, folder, {
      ...this.deps,
      onProgress: (p) => this.opts.emit('library:scanProgress', { folderId, ...p })
    })

    if (result.added.length || result.updated.length || result.missing.length) {
      this.opts.emit('library:changed', {
        added: result.added,
        updated: result.updated,
        missing: result.missing,
        removed: []
      })
    }
    if (this.opts.afterScan) {
      try {
        await this.opts.afterScan(result, () => this.disposed)
      } catch (err) {
        console.error('[scanner] afterScan gagal:', err)
      }
    }
    return result
  }
}
