import { createStore } from './store'

/**
 * Dialog isi nama (buat / ganti nama playlist). Electron tidak mendukung window.prompt(),
 * jadi dialognya dibuat sendiri. `submit` mengembalikan pesan error (dialog tetap terbuka)
 * atau null (dialog ditutup).
 */
export interface NameRequest {
  title: string
  confirm: string
  initial: string
  submit: (name: string) => Promise<string | null>
}

export const nameDialog = createStore<NameRequest | null>(null)

export function askName(req: NameRequest): void {
  nameDialog.set(req)
}

export function closeNameDialog(): void {
  nameDialog.set(null)
}

/** Dialog konfirmasi bergaya app, pengganti window.confirm() bawaan. */
export interface ConfirmRequest {
  title: string
  message: string
  /** Teks monospace di kotak terpisah (mis. path folder). */
  detail?: string
  /** Peringatan tambahan yang disorot (mis. lagu ikut hilang dari playlist). */
  warning?: string
  confirm: string
  /** Aksi merusak (hapus): tombol merah, fokus awal di "Batal". */
  danger?: boolean
  icon?: 'trash' | 'folder'
}

interface PendingConfirm extends ConfirmRequest {
  resolve: (ok: boolean) => void
}

export const confirmDialog = createStore<PendingConfirm | null>(null)

export function askConfirm(req: ConfirmRequest): Promise<boolean> {
  confirmDialog.get()?.resolve(false)
  return new Promise((resolve) => confirmDialog.set({ ...req, resolve }))
}

export function answerConfirm(ok: boolean): void {
  const pending = confirmDialog.get()
  if (!pending) return
  confirmDialog.set(null)
  pending.resolve(ok)
}
