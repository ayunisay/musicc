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
  /** coverKey album lagu ini (lihat AlbumRow.coverKey). */
  coverKey: string | null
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

export interface AlbumRow {
  id: number
  title: string
  artistId: number // album artist
  artistName: string
  year: number | null
  trackCount: number
  durationMs: number
  /** Nama file thumbnail (juga dipakai sebagai cache-buster URL); null = tanpa cover. */
  coverKey: string | null
}

/** Playlist buatan pengguna (M2). Jumlah & durasi mencakup lagu yang filenya hilang. */
export interface PlaylistRow {
  id: number
  name: string
  trackCount: number
  durationMs: number
  createdAt: number
  updatedAt: number
}

/** Batas jumlah lagu per playlist (sama dengan MAX_QUEUE_ITEMS). */
export const MAX_PLAYLIST_TRACKS = 20_000
/** Batas panjang nama playlist (karakter, setelah dirapikan). */
export const MAX_PLAYLIST_NAME = 200

export const ALBUM_SORTS = ['title', 'artist', 'year'] as const
export type AlbumSort = (typeof ALBUM_SORTS)[number]

export interface ArtistRow {
  id: number
  name: string
  trackCount: number
  albumCount: number
  /** Cover salah satu albumnya, untuk avatar di daftar artis. */
  coverAlbumId: number | null
  coverKey: string | null
}

/** Pilihan tema: ikut Windows (bawaan) atau dipaksa terang/gelap. */
export type ThemePref = 'system' | 'light' | 'dark'

/** Satu baris lirik; timeMs null = lirik tanpa cap waktu. */
export interface LyricLine {
  timeMs: number | null
  text: string
}

export interface Lyrics {
  /** lrc/txt = file di samping lagu; embedded = tertanam di tag. */
  source: 'lrc' | 'txt' | 'embedded'
  synced: boolean
  lines: LyricLine[]
}
