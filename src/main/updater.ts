import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '../shared/types'

// M4: pembaruan otomatis lewat GitHub Releases (ayunisay/musicc; lihat `publish` di
// electron-builder.yml). Hanya aktif di app terpasang: saat dev tidak ada app-update.yml.
// Unduhan jalan di latar; dipasang saat app ditutup, atau segera lewat "Mulai ulang & perbarui".

const CHECK_DELAY_MS = 10_000
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

let status: UpdateStatus = app.isPackaged ? { state: 'idle' } : { state: 'disabled' }
let emit: (s: UpdateStatus) => void = () => {}

function set(next: UpdateStatus): void {
  status = next
  emit(next)
}

function friendly(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|net::ERR_/i.test(msg)) {
    return 'Tidak ada koneksi internet.'
  }
  if (/latest\.yml|404|Unable to find latest version|No published versions/i.test(msg)) {
    return 'Belum ada rilis yang bisa dipasang di GitHub.'
  }
  return 'Gagal memeriksa pembaruan.'
}

export function getUpdateStatus(): UpdateStatus {
  return status
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (status.state === 'disabled' || status.state === 'downloading' || status.state === 'ready') {
    return status
  }
  set({ state: 'checking' })
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    console.error('[updater]', err)
    set({ state: 'error', message: friendly(err) })
  }
  return status
}

/** Tutup app dan pasang versi yang sudah diunduh. */
export function installUpdate(): void {
  if (status.state !== 'ready') return
  autoUpdater.quitAndInstall(true, true) // diam-diam, lalu buka lagi
}

export function startUpdater(onStatus: (s: UpdateStatus) => void): void {
  emit = onStatus
  if (!app.isPackaged) return

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = null
  autoUpdater.on('update-not-available', () => set({ state: 'none', checkedAt: Date.now() }))
  autoUpdater.on('update-available', (info) =>
    set({ state: 'downloading', version: info.version, percent: 0 })
  )
  autoUpdater.on('download-progress', (p) => {
    if (status.state === 'downloading') set({ ...status, percent: Math.round(p.percent) })
  })
  autoUpdater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version }))
  autoUpdater.on('error', (err) => {
    console.error('[updater]', err)
    set({ state: 'error', message: friendly(err) })
  })

  setTimeout(() => void checkForUpdates(), CHECK_DELAY_MS)
  setInterval(() => void checkForUpdates(), CHECK_EVERY_MS).unref()
}
