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
  /** Nama file thumbnail cover album lagu ini (juga cache-buster URL); null = tanpa cover. */
  coverKey: string | null
}

export const TRACK_SORTS = ['title', 'artist', 'addedAt', 'duration'] as const
export type TrackSort = (typeof TRACK_SORTS)[number]

export interface TrackListQuery {
  offset: number // >= 0
  limit: number // 1..500
  sort: TrackSort
  dir: 'asc' | 'desc'
  status?: TrackStatus // default: semua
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

/** Batas jumlah lagu per permintaan favorites:set (sama dengan MAX_QUEUE_ITEMS). */
export const MAX_FAVORITE_BATCH = 20_000

/** Batas jumlah lagu per playlist (sama dengan MAX_QUEUE_ITEMS). */
export const MAX_PLAYLIST_TRACKS = 20_000
/** Batas panjang nama playlist (karakter, setelah dirapikan). */
export const MAX_PLAYLIST_NAME = 200

export interface ArtistRow {
  id: number
  name: string
  trackCount: number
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

/** Status pembaruan otomatis (M4). 'disabled' = bukan app terpasang (mis. saat dev). */
export type UpdateStatus =
  | { state: 'disabled' }
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'none'; checkedAt: number }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string }

/** Normalisasi volume: lagu yang perlu dianalisis (fingerprint dikirim balik saat menyimpan). */
export interface LoudnessPending {
  id: number
  fingerprint: string
  /** Untuk memilih sample rate dekode / melewati lagu yang sangat panjang. */
  durationMs: number | null
}

/** Hasil analisis satu lagu; null = belum / gagal dianalisis. */
export interface LoudnessInfo {
  lufs: number | null
  peak: number | null
}

export interface LoudnessStats {
  /** Lagu berstatus ok. */
  total: number
  /** Sudah dianalisis dengan versi algoritma sekarang (termasuk yang gagal). */
  done: number
  failed: number
}

/** Status pemutaran untuk tooltip + menu ikon tray. */
export interface TrayPlayback {
  title: string
  artist: string
  playing: boolean
  hasTrack: boolean
}

/** Perintah dari menu ikon tray ke pemutar. */
export type TrayCommand = 'toggle' | 'next' | 'prev'

/** Satu salinan di kelompok lagu dobel. */
export interface DuplicateTrack extends TrackRow {
  /** Folder tempat file berada. */
  folder: string
  bitrate: number | null
  fileSize: number
  /** Dipakai di berapa playlist. */
  playlistCount: number
  liked: boolean
  /** Salinan yang disarankan disimpan (bitrate tertinggi). */
  keep: boolean
}

/** exact = isi audio identik; similar = judul + artis sama, durasi selisih ≤ 3 detik. */
export interface DuplicateGroup {
  kind: 'exact' | 'similar'
  tracks: DuplicateTrack[]
}

export interface RecapTrack {
  title: string
  artist: string
  plays: number
  listenedMs: number
  /** null = lagunya sudah tidak ada di pustaka. */
  track: TrackRow | null
}

export interface RecapArtist {
  name: string
  artistId: number | null
  plays: number
  listenedMs: number
}

/** Rekap putaran dalam satu rentang waktu. */
export interface Recap {
  /** Putaran pertama yang pernah tercatat (semua waktu), untuk pilihan tahun. */
  firstPlayedAt: number | null
  plays: number
  listenedMs: number
  trackCount: number
  /** Jam (0–23, waktu lokal) dengan waktu dengar terbanyak. */
  favoriteHour: number | null
  topTracks: RecapTrack[]
  topArtists: RecapArtist[]
}
