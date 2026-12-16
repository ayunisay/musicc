// Tipe data bersama main ↔ preload ↔ renderer. TANPA dependensi Node/Electron.
// Semua waktu = unix epoch milidetik.

export type TrackStatus = 'ok' | 'missing' | 'error'

export interface LibraryFolder {
  id: number
  path: string
  addedAt: number
  lastScannedAt: number | null
}

export interface TrackRow {
  id: number
  title: string
  artistId: number
  artistName: string
  albumId: number | null
  albumTitle: string | null
  genre: string | null
  trackNo: number | null
  discNo: number | null
  year: number | null
  durationMs: number | null
  fileName: string
  status: TrackStatus
}

export const TRACK_SORTS = ['title', 'artist', 'album', 'addedAt', 'duration'] as const
export type TrackSort = (typeof TRACK_SORTS)[number]

export interface TrackListQuery {
  offset: number // >= 0
  limit: number // 1..500
  sort: TrackSort
  dir: 'asc' | 'desc'
  status?: TrackStatus // default: semua
}
