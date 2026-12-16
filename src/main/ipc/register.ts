import { BrowserWindow, ipcMain } from 'electron'
import type {
  EventChannel,
  EventContract,
  InvokeChannel,
  InvokeReq,
  InvokeRes
} from '../../shared/ipc-contract'
import { toResult } from './result'

/**
 * Mendaftarkan handler bertipe. `req` dari renderer TIDAK tepercaya:
 * tipenya hanya janji kontrak, service tetap wajib memvalidasi.
 */
export function handle<K extends InvokeChannel>(
  channel: K,
  fn: (req: InvokeReq<K>) => InvokeRes<K> | Promise<InvokeRes<K>>
): void {
  ipcMain.handle(channel, (_event, req: InvokeReq<K>) => toResult(() => fn(req)))
}

/** Mengirim event ke semua window. */
export function broadcast<K extends EventChannel>(channel: K, payload: EventContract[K]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}
