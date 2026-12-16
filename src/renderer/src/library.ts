import { createStore, useStore } from './store'

/**
 * Nomor versi pustaka: naik setiap ada perubahan dari main (lagu berubah, cover selesai dibuat).
 * View memakainya sebagai kunci untuk memuat ulang data.
 */
const version = createStore(0)
const bump = (): void => version.set((v) => v + 1)
window.api.on('library:changed', bump)
window.api.on('library:coversChanged', bump)

export function useLibraryVersion(): number {
  return useStore(version)
}

/** Dipanggil setelah aksi lokal yang mengubah pustaka (mis. hapus folder). */
export const bumpLibraryVersion = bump
