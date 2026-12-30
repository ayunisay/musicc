// Sumber kebenaran kontrak IPC. Ubah file ini dulu, baru implementasi.
// Nama channel: 'domain:aksi'. Dipesan untuk milestone berikutnya (jangan dipakai untuk hal lain):
//   'search:*' (M1), 'eq:*' (M3)
// Dipakai: 'app:*', 'library:*', 'tracks:*', 'queue:*' (0.6), 'artists:*' (0.7),
//   'settings:*' (tema, 0.7; pengaturan lain menyusul di M3), 'lyrics:*', 'playlist:*' (M2),
//   'favorites:*' (favorit, di luar roadmap), 'update:*' (M4),
//   'loudness:*' (normalisasi volume, di luar roadmap)

import type { QueueSnapshot } from './queue'
import type {
  ArtistRow,
  DuplicateGroup,
  LibraryFolder,
  LoudnessInfo,
  LoudnessPending,
  LoudnessStats,
  Lyrics,
  PlaylistRow,
  TrackListQuery,
  Recap,
  ThemePref,
  TrackRow,
  TrackSort,
  TrayCommand,
  TrayPlayback,
  UpdateStatus
} from './types'

export type ErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'IO_ERROR'
  | 'DB_ERROR'
  | 'CANCELLED'
  | 'NOT_IMPLEMENTED'
  | 'INTERNAL'

export interface AppErrorPayload {
  code: ErrorCode
  message: string
}

/** Semua handler mengembalikan envelope ini; handler tidak pernah throw ke renderer. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: AppErrorPayload }

/** Request/response (ipcRenderer.invoke ↔ ipcMain.handle). */
export interface InvokeContract {
  'app:ping': { req: void; res: { pong: true; version: string } }

  'library:listFolders': { req: void; res: LibraryFolder[] }
  /** Main membuka dialog pilih folder; null = dibatalkan pengguna. */
  'library:addFolder': { req: void; res: LibraryFolder | null }
  'library:removeFolder': { req: { folderId: number }; res: void }
  /** Berapa lagu dari folder ini ada di playlist (untuk peringatan sebelum folder dihapus). */
  'library:folderPlaylistUsage': {
    req: { folderId: number }
    res: { tracks: number; playlists: number }
  }
  /** Async; progres via event 'library:scanProgress'. Diimplementasi di tahap 0.4. */
  'library:rescan': { req: { folderId?: number }; res: void }

  'tracks:list': { req: TrackListQuery; res: { items: TrackRow[]; total: number } }
  /** Hasil mengikuti urutan `ids`; id yang tidak ada dilewati. Maks 1000 id. */
  'tracks:getMany': { req: { ids: number[] }; res: TrackRow[] }
  /** Id lagu yang bisa diputar (status ≠ missing), urutan sama seperti tracks:list. Untuk "putar dari sini". */
  'tracks:ids': { req: { sort: TrackSort; dir: 'asc' | 'desc' }; res: number[] }
  /** Buka Explorer dengan file lagu terpilih. File tidak ada → NOT_FOUND. */
  'tracks:reveal': { req: { trackId: number }; res: void }

  /** Artis yang punya minimal satu lagu, urut nama. */
  'artists:list': { req: void; res: ArtistRow[] }
  /** Lagu artis, dikelompokkan per album (tanpa album di akhir). */
  'artists:get': { req: { artistId: number }; res: { artist: ArtistRow; tracks: TrackRow[] } }

  /** Antrean terakhir yang disimpan; null bila belum ada / rusak. */
  'queue:load': { req: void; res: QueueSnapshot | null }
  'queue:save': { req: QueueSnapshot; res: void }

  /** File .lrc/.txt di samping lagu, lalu lirik tertanam; null bila tidak ada. */
  'lyrics:get': { req: { trackId: number }; res: Lyrics | null }

  /** Semua playlist, urut nama. */
  'playlist:list': { req: void; res: PlaylistRow[] }
  /** Lagu urut posisi, termasuk yang filenya hilang (status 'missing'). */
  'playlist:get': {
    req: { playlistId: number }
    res: { playlist: PlaylistRow; tracks: TrackRow[] }
  }
  /** Id lagu yang bisa diputar (status ≠ missing), urut posisi. */
  'playlist:ids': { req: { playlistId: number }; res: number[] }
  /** Nama dirapikan; bentrok (tanpa beda huruf besar/kecil) → INVALID_INPUT. */
  'playlist:create': { req: { name: string; trackIds?: number[] }; res: PlaylistRow }
  'playlist:rename': { req: { playlistId: number; name: string }; res: PlaylistRow }
  'playlist:delete': { req: { playlistId: number }; res: void }
  /** Salinan bernama "Nama (salinan)", "Nama (salinan 2)", dst. */
  'playlist:duplicate': { req: { playlistId: number }; res: PlaylistRow }
  /** Ditambahkan di akhir; yang sudah ada / dobel / tak dikenal dilewati. */
  'playlist:addTracks': {
    req: { playlistId: number; trackIds: number[] }
    res: { added: number; skipped: number }
  }
  /** Id yang tidak ada di playlist diabaikan. */
  'playlist:removeTracks': { req: { playlistId: number; trackIds: number[] }; res: void }
  /** Urutan lengkap; harus berisi himpunan lagu yang sama persis dengan isi playlist. */
  'playlist:reorder': { req: { playlistId: number; trackIds: number[] }; res: void }

  /** Id lagu favorit, terbaru disukai dulu. playableOnly: lewati yang filenya hilang. */
  'favorites:ids': { req: { playableOnly: boolean }; res: number[] }
  /** Lagu favorit (termasuk yang filenya hilang), terbaru disukai dulu. */
  'favorites:list': { req: void; res: TrackRow[] }
  /** Tandai / hapus tanda favorit. Id tak dikenal dilewati; mengembalikan jumlah yang berubah. */
  'favorites:set': { req: { trackIds: number[]; liked: boolean }; res: { changed: number } }

  /** Lagu yang perlu dianalisis loudness-nya (maks 100 per panggilan). */
  'loudness:pending': { req: { limit: number }; res: LoudnessPending[] }
  /** Simpan hasil; lufs null = gagal / hening. saved false bila file berubah sementara itu. */
  'loudness:save': {
    req: { trackId: number; fingerprint: string; lufs: number | null; peak: number | null }
    res: { saved: boolean }
  }
  'loudness:get': { req: { trackId: number }; res: LoudnessInfo }
  'loudness:stats': { req: void; res: LoudnessStats }

  /** Lagu sudah cukup lama didengar → catat satu putaran. */
  'plays:start': { req: { trackId: number; listenedMs: number }; res: { playId: number } }
  'plays:update': { req: { playId: number; listenedMs: number }; res: void }
  /** Rentang [from, to) dalam epoch ms. */
  'recap:get': { req: { from: number; to: number }; res: Recap }

  /** Status pembaruan otomatis saat ini. */
  'update:status': { req: void; res: UpdateStatus }
  /** Periksa pembaruan sekarang (unduh otomatis bila ada). */
  'update:check': { req: void; res: UpdateStatus }
  /** Tutup app dan pasang pembaruan yang sudah diunduh. */
  'update:install': { req: void; res: void }

  /** Bawaan 'system' (ikut Windows). */
  'settings:getTheme': { req: void; res: ThemePref }
  /** Disimpan dan langsung diterapkan ke semua jendela. */
  'settings:setTheme': { req: { theme: ThemePref }; res: ThemePref }
  /** Normalisasi volume; bawaan aktif. */
  'settings:getNormalize': { req: void; res: boolean }
  'settings:setNormalize': { req: { enabled: boolean }; res: boolean }
  /** Tombol X: sembunyikan ke tray (bawaan) atau tutup Musicc. */
  'settings:getCloseToTray': { req: void; res: boolean }
  /** Warna app mengikuti lagu yang diputar. */
  'settings:getTrackColor': { req: void; res: boolean }
  'settings:setTrackColor': { req: { enabled: boolean }; res: boolean }
  'settings:setCloseToTray': { req: { enabled: boolean }; res: boolean }
  /** Lagu dobel. */
  'duplicates:list': { req: void; res: DuplicateGroup[] }
  'duplicates:count': { req: void; res: number }
  /** Buang trackId ke Recycle Bin; playlist + ❤ dipindah ke keepId. */
  'duplicates:trash': { req: { trackId: number; keepId: number }; res: void }
  /** "Bukan dobel". */
  'duplicates:ignore': { req: { trackIds: number[] }; res: { ignored: number } }
  /** Renderer melaporkan lagu aktif + status putar untuk ikon tray. */
  'tray:setPlayback': { req: TrayPlayback; res: void }
}

/** Event main → renderer (webContents.send ↔ ipcRenderer.on). */
export interface EventContract {
  'library:scanProgress': {
    folderId: number
    scanned: number
    total: number | null
    phase: 'walking' | 'reading' | 'done'
  }
  'library:changed': { added: number[]; updated: number[]; missing: number[]; removed: number[] }
  /** Thumbnail cover selesai dibuat/dihapus untuk album-album ini. */
  'library:coversChanged': { albumIds: number[] }
  /** Playlist dibuat, diganti nama, isinya berubah, atau dihapus (deleted: true). */
  'playlist:changed': { playlistId: number; deleted?: true }
  /** Daftar favorit berubah. */
  'favorites:changed': Record<string, never>
  'update:status': UpdateStatus
  /** Perintah dari menu ikon tray. */
  'player:command': { action: TrayCommand }
}

export type InvokeChannel = keyof InvokeContract
export type EventChannel = keyof EventContract
export type InvokeReq<K extends InvokeChannel> = InvokeContract[K]['req']
export type InvokeRes<K extends InvokeChannel> = InvokeContract[K]['res']
/** Channel dengan req `void` dipanggil tanpa argumen kedua. */
export type InvokeArgs<K extends InvokeChannel> = [InvokeReq<K>] extends [void]
  ? []
  : [InvokeReq<K>]

/** API yang diekspos preload sebagai `window.api`. */
export interface MusiccApi {
  invoke<K extends InvokeChannel>(channel: K, ...args: InvokeArgs<K>): Promise<Result<InvokeRes<K>>>
  /** Mengembalikan fungsi unsubscribe. */
  on<K extends EventChannel>(channel: K, listener: (payload: EventContract[K]) => void): () => void
}

// Allowlist runtime. `Record<Channel, true>` memaksa daftar ini selalu sama persis dengan kontrak.
const INVOKE_CHANNELS: Record<InvokeChannel, true> = {
  'app:ping': true,
  'library:listFolders': true,
  'library:addFolder': true,
  'library:removeFolder': true,
  'library:folderPlaylistUsage': true,
  'library:rescan': true,
  'tracks:list': true,
  'tracks:getMany': true,
  'tracks:ids': true,
  'tracks:reveal': true,
  'artists:list': true,
  'artists:get': true,
  'queue:load': true,
  'queue:save': true,
  'lyrics:get': true,
  'playlist:list': true,
  'playlist:get': true,
  'playlist:ids': true,
  'playlist:create': true,
  'playlist:rename': true,
  'playlist:delete': true,
  'playlist:duplicate': true,
  'playlist:addTracks': true,
  'playlist:removeTracks': true,
  'playlist:reorder': true,
  'favorites:ids': true,
  'favorites:list': true,
  'favorites:set': true,
  'loudness:pending': true,
  'loudness:save': true,
  'loudness:get': true,
  'loudness:stats': true,
  'plays:start': true,
  'plays:update': true,
  'recap:get': true,
  'update:status': true,
  'update:check': true,
  'update:install': true,
  'settings:getTheme': true,
  'settings:setTheme': true,
  'settings:getNormalize': true,
  'settings:getCloseToTray': true,
  'settings:getTrackColor': true,
  'settings:setTrackColor': true,
  'settings:setCloseToTray': true,
  'tray:setPlayback': true,
  'duplicates:list': true,
  'duplicates:count': true,
  'duplicates:trash': true,
  'duplicates:ignore': true,
  'settings:setNormalize': true
}

const EVENT_CHANNELS: Record<EventChannel, true> = {
  'library:scanProgress': true,
  'library:changed': true,
  'library:coversChanged': true,
  'playlist:changed': true,
  'favorites:changed': true,
  'update:status': true,
  'player:command': true
}

const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key)

export function isInvokeChannel(ch: unknown): ch is InvokeChannel {
  return typeof ch === 'string' && hasOwn(INVOKE_CHANNELS, ch)
}

export function isEventChannel(ch: unknown): ch is EventChannel {
  return typeof ch === 'string' && hasOwn(EVENT_CHANNELS, ch)
}
