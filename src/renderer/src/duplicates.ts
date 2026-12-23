import { createStore, useStore } from './store'
import { showToast } from './toast'

// Jumlah kelompok lagu dobel: menu "Lagu dobel" di sidebar hanya muncul kalau ada.
const count = createStore<number>(0)

export function useDuplicateCount(): number {
  return useStore(count)
}

/**
 * Hitung ulang lagu dobel. Kalau ada lagu baru (`added`) yang ternyata dobel, tampilkan
 * pemberitahuan singkat.
 */
export async function refreshDuplicates(added: readonly number[] = []): Promise<void> {
  if (added.length === 0) {
    const r = await window.api.invoke('duplicates:count')
    if (r.ok) count.set(r.data)
    return
  }
  const r = await window.api.invoke('duplicates:list')
  if (!r.ok) return
  count.set(r.data.length)
  const fresh = new Set(added)
  const hits = r.data.filter((g) => g.tracks.some((t) => fresh.has(t.id))).length
  if (hits > 0) {
    showToast(
      hits === 1
        ? 'Lagu yang baru ditambahkan ternyata dobel. Lihat di menu "Lagu dobel".'
        : `${hits} lagu baru ternyata dobel. Lihat di menu "Lagu dobel".`
    )
  }
}

export function startDuplicateWatch(): void {
  window.api.on('library:changed', (c) => void refreshDuplicates(c.added))
  void refreshDuplicates()
}
