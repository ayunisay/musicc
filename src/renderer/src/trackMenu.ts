import {
  Copy,
  FolderOpen,
  Heart,
  HeartOff,
  ListEnd,
  ListMusic,
  ListPlus,
  ListStart,
  Pencil,
  Play,
  Plus,
  Trash,
  X
} from 'lucide-react'
import type { PlaylistRow, TrackRow } from '../../shared/types'
import { player } from './audio/player'
import { isLiked, toggleLike } from './favorites'
import { openMenu, type MenuEntry } from './menu'
import {
  addToPlaylist,
  createPlaylistFlow,
  deletePlaylistFlow,
  duplicatePlaylistFlow,
  playlists,
  renamePlaylistFlow
} from './playlists'
import { showToast } from './toast'

/** Isi submenu "Tambah ke playlist": playlist baru, lalu semua playlist yang ada. */
export function playlistEntries(tracks: TrackRow[]): MenuEntry[] {
  const lists = playlists.get()
  return [
    { label: 'Playlist baru…', icon: Plus, onSelect: () => createPlaylistFlow(tracks) },
    ...(lists.length > 0 ? ['separator' as const] : []),
    ...lists.map((p) => ({
      label: p.name,
      icon: ListMusic,
      onSelect: () => void addToPlaylist(p, tracks)
    }))
  ]
}

async function reveal(trackId: number): Promise<void> {
  const r = await window.api.invoke('tracks:reveal', { trackId })
  if (!r.ok) showToast(r.error.message, 'error')
}

interface TrackMenuOptions {
  onPlay?: () => void
  /** Ada di view playlist: tambah item "Hapus dari playlist". */
  onRemove?: () => void
}

export function openTrackMenu(
  x: number,
  y: number,
  track: TrackRow,
  { onPlay, onRemove }: TrackMenuOptions = {}
): void {
  const playable = track.status !== 'missing'
  openMenu(x, y, [
    ...(onPlay ? [{ label: 'Putar', icon: Play, disabled: !playable, onSelect: onPlay }] : []),
    {
      label: 'Putar berikutnya',
      icon: ListStart,
      disabled: !playable,
      onSelect: () => player.enqueue([track], 'next')
    },
    {
      label: 'Tambah ke antrean',
      icon: ListEnd,
      disabled: !playable,
      onSelect: () => player.enqueue([track], 'end')
    },
    { label: 'Tambah ke playlist', icon: ListPlus, submenu: playlistEntries([track]) },
    isLiked(track.id)
      ? { label: 'Hapus dari Disukai', icon: HeartOff, onSelect: () => toggleLike(track) }
      : { label: 'Sukai', icon: Heart, onSelect: () => toggleLike(track) },
    'separator',
    ...(onRemove ? [{ label: 'Hapus dari playlist', icon: X, onSelect: onRemove }] : []),
    {
      label: 'Buka di Explorer',
      icon: FolderOpen,
      disabled: !playable,
      onSelect: () => void reveal(track.id)
    }
  ])
}

/** Menu untuk playlist itu sendiri (klik kanan di sidebar / tombol ⋯ di header). */
export function playlistActionEntries(p: PlaylistRow): MenuEntry[] {
  return [
    { label: 'Ganti nama…', icon: Pencil, onSelect: () => renamePlaylistFlow(p) },
    { label: 'Duplikat', icon: Copy, onSelect: () => void duplicatePlaylistFlow(p) },
    'separator',
    { label: 'Hapus playlist…', icon: Trash, onSelect: () => void deletePlaylistFlow(p) }
  ]
}
