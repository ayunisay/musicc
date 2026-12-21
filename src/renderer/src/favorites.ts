import type { TrackRow } from '../../shared/types'
import { plural } from './format'
import { createStore, useStore } from './store'
import { showToast } from './toast'

// Favorit di renderer: himpunan id lagu yang disukai, dimuat ulang setiap 'favorites:changed'.
// Dipakai tombol ❤ di baris lagu, bar Now Playing, menu klik kanan, dan view "Disukai".

const liked = createStore<ReadonlySet<number>>(new Set())
/** Naik setiap 'favorites:changed'; kunci muat ulang view "Disukai". */
const version = createStore(0)

let seq = 0
async function refresh(): Promise<void> {
  const mine = ++seq
  const r = await window.api.invoke('favorites:ids', { playableOnly: false })
  if (mine !== seq) return
  if (r.ok) liked.set(new Set(r.data))
  else console.error('[favorites]', r.error.message)
}

window.api.on('favorites:changed', () => {
  version.set((n) => n + 1)
  void refresh()
})
void refresh()

export function useLiked(trackId: number): boolean {
  return useStore(liked).has(trackId)
}

export function useLikedCount(): number {
  return useStore(liked).size
}

export function useFavoritesVersion(): number {
  return useStore(version)
}

export function isLiked(trackId: number): boolean {
  return liked.get().has(trackId)
}

async function setLiked(tracks: TrackRow[], on: boolean): Promise<boolean> {
  // Langsung tampil (optimistik); main mengirim 'favorites:changed' untuk angka yang pasti.
  const next = new Set(liked.get())
  for (const t of tracks) {
    if (on) next.add(t.id)
    else next.delete(t.id)
  }
  liked.set(next)
  const r = await window.api.invoke('favorites:set', {
    trackIds: tracks.map((t) => t.id),
    liked: on
  })
  if (!r.ok) {
    showToast(r.error.message, 'error')
    void refresh()
    return false
  }
  return true
}

export function toggleLike(track: TrackRow): void {
  const on = !isLiked(track.id)
  void setLiked([track], on).then((ok) => {
    if (ok) showToast(on ? 'Ditambahkan ke Disukai' : 'Dihapus dari Disukai')
  })
}

/** Sukai banyak lagu sekaligus (mis. semua lagu artis). */
export function likeAll(tracks: TrackRow[]): void {
  const fresh = tracks.filter((t) => !isLiked(t.id))
  if (fresh.length === 0) return showToast('Semua lagu ini sudah disukai')
  void setLiked(fresh, true).then((ok) => {
    if (ok) showToast(`${plural(fresh.length, 'lagu')} ditambahkan ke Disukai`)
  })
}
