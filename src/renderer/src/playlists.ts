import type { PlaylistRow, TrackRow } from '../../shared/types'
import { askConfirm, askName } from './dialog'
import { plural } from './format'
import { currentView, forgetPlaylist, goRoot } from './nav'
import { createStore, useStore } from './store'
import { showToast } from './toast'

// State & aksi playlist di renderer (M2 tahap 2.4). Daftar dimuat ulang setiap ada
// 'playlist:changed' (jumlah/nama berubah) atau 'library:changed' (lagu hilang/berubah durasi).

export const playlists = createStore<PlaylistRow[]>([])
/** Naik setiap 'playlist:changed'; dipakai view playlist sebagai kunci muat ulang. */
const version = createStore(0)

let refreshSeq = 0
async function refresh(): Promise<void> {
  const seq = ++refreshSeq
  const r = await window.api.invoke('playlist:list')
  if (seq !== refreshSeq) return // ada muat ulang yang lebih baru
  if (r.ok) playlists.set(r.data)
  else console.error('[playlist]', r.error.message)
}

window.api.on('playlist:changed', ({ playlistId, deleted }) => {
  if (deleted) {
    const v = currentView()
    if (v.name === 'playlist' && v.id === playlistId) goRoot({ name: 'tracks' })
    forgetPlaylist(playlistId)
  }
  version.set((n) => n + 1)
  void refresh()
})
window.api.on('library:changed', () => void refresh())
void refresh()

export function usePlaylists(): PlaylistRow[] {
  return useStore(playlists)
}

export function usePlaylistVersion(): number {
  return useStore(version)
}

const quoted = (name: string): string => `"${name}"`

/** Dialog nama → buat playlist. Tanpa lagu: langsung dibuka. Dengan lagu: cukup toast. */
export function createPlaylistFlow(tracks: TrackRow[] = []): void {
  askName({
    title: 'Playlist baru',
    confirm: 'Buat',
    initial: '',
    submit: async (name) => {
      const r = await window.api.invoke('playlist:create', {
        name,
        trackIds: tracks.map((t) => t.id)
      })
      if (!r.ok) return r.error.message
      if (tracks.length > 0) {
        showToast(`${plural(r.data.trackCount, 'lagu')} ditambahkan ke ${quoted(r.data.name)}`)
      } else {
        goRoot({ name: 'playlist', id: r.data.id })
      }
      return null
    }
  })
}

export async function addToPlaylist(p: PlaylistRow, tracks: TrackRow[]): Promise<void> {
  if (tracks.length === 0) return
  const r = await window.api.invoke('playlist:addTracks', {
    playlistId: p.id,
    trackIds: tracks.map((t) => t.id)
  })
  if (!r.ok) return showToast(r.error.message, 'error')
  const { added, skipped } = r.data
  if (added === 0) {
    showToast(
      tracks.length === 1
        ? `Lagu ini sudah ada di ${quoted(p.name)}`
        : `Semua lagu sudah ada di ${quoted(p.name)}`
    )
  } else {
    const rest = skipped > 0 ? `, ${skipped.toLocaleString('id-ID')} sudah ada` : ''
    showToast(`${plural(added, 'lagu')} ditambahkan ke ${quoted(p.name)}${rest}`)
  }
}

export function renamePlaylistFlow(p: PlaylistRow): void {
  askName({
    title: 'Ganti nama playlist',
    confirm: 'Simpan',
    initial: p.name,
    submit: async (name) => {
      const r = await window.api.invoke('playlist:rename', { playlistId: p.id, name })
      return r.ok ? null : r.error.message
    }
  })
}

export async function duplicatePlaylistFlow(p: PlaylistRow): Promise<void> {
  const r = await window.api.invoke('playlist:duplicate', { playlistId: p.id })
  if (!r.ok) return showToast(r.error.message, 'error')
  showToast(`Disalin sebagai ${quoted(r.data.name)}`)
  goRoot({ name: 'playlist', id: r.data.id })
}

export async function deletePlaylistFlow(p: PlaylistRow): Promise<void> {
  const ok = await askConfirm({
    title: 'Hapus playlist?',
    message: `Playlist ${quoted(p.name)} akan dihapus. Lagu-lagunya tetap ada di pustaka.`,
    confirm: 'Hapus playlist',
    danger: true,
    icon: 'trash'
  })
  if (!ok) return
  const r = await window.api.invoke('playlist:delete', { playlistId: p.id })
  if (!r.ok) return showToast(r.error.message, 'error')
  showToast(`Playlist ${quoted(p.name)} dihapus`)
}
