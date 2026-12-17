// Sumber kebenaran kontrak IPC. Ubah file ini dulu, baru implementasi.
// Nama channel: 'domain:aksi'. Dipesan untuk milestone berikutnya (jangan dipakai untuk hal lain):
//   'search:*' (M1), 'playlist:*' (M2), 'eq:*' (M3)
// Dipakai: 'app:*', 'library:*', 'tracks:*', 'queue:*' (0.6), 'albums:*', 'artists:*' (0.7),
//   'settings:*' (tema, 0.7; pengaturan lain menyusul di M3), 'lyrics:*'

import type { QueueSnapshot } from './queue'
import type {
  AlbumRow,
  AlbumSort,
  ArtistRow,
  LibraryFolder,
  Lyrics,
  TrackListQuery,
  ThemePref,
  TrackRow,
  TrackSort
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
  /** Async; progres via event 'library:scanProgress'. Diimplementasi di tahap 0.4. */
  'library:rescan': { req: { folderId?: number }; res: void }

  'tracks:list': { req: TrackListQuery; res: { items: TrackRow[]; total: number } }
  /** Hasil mengikuti urutan `ids`; id yang tidak ada dilewati. Maks 1000 id. */
  'tracks:getMany': { req: { ids: number[] }; res: TrackRow[] }
  /** Id lagu yang bisa diputar (status ≠ missing), urutan sama seperti tracks:list. Untuk "putar dari sini". */
  'tracks:ids': { req: { sort: TrackSort; dir: 'asc' | 'desc' }; res: number[] }

  /** Semua album (tanpa paging; jumlah album jauh lebih kecil dari lagu). */
  'albums:list': { req: { sort: AlbumSort; dir: 'asc' | 'desc' }; res: AlbumRow[] }
  /** Lagu urut disc → track → judul. */
  'albums:get': { req: { albumId: number }; res: { album: AlbumRow; tracks: TrackRow[] } }
  /** Artis yang punya minimal satu lagu atau album, urut nama. */
  'artists:list': { req: void; res: ArtistRow[] }
  /** Album = album milik artis atau yang memuat lagunya. Lagu = lagu dengan artis ini. */
  'artists:get': {
    req: { artistId: number }
    res: { artist: ArtistRow; albums: AlbumRow[]; tracks: TrackRow[] }
  }

  /** Antrean terakhir yang disimpan; null bila belum ada / rusak. */
  'queue:load': { req: void; res: QueueSnapshot | null }
  'queue:save': { req: QueueSnapshot; res: void }

  /** File .lrc/.txt di samping lagu, lalu lirik tertanam; null bila tidak ada. */
  'lyrics:get': { req: { trackId: number }; res: Lyrics | null }

  /** Bawaan 'system' (ikut Windows). */
  'settings:getTheme': { req: void; res: ThemePref }
  /** Disimpan dan langsung diterapkan ke semua jendela. */
  'settings:setTheme': { req: { theme: ThemePref }; res: ThemePref }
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
  'library:rescan': true,
  'tracks:list': true,
  'tracks:getMany': true,
  'tracks:ids': true,
  'albums:list': true,
  'albums:get': true,
  'artists:list': true,
  'artists:get': true,
  'queue:load': true,
  'queue:save': true,
  'lyrics:get': true,
  'settings:getTheme': true,
  'settings:setTheme': true
}

const EVENT_CHANNELS: Record<EventChannel, true> = {
  'library:scanProgress': true,
  'library:changed': true,
  'library:coversChanged': true
}

const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key)

export function isInvokeChannel(ch: unknown): ch is InvokeChannel {
  return typeof ch === 'string' && hasOwn(INVOKE_CHANNELS, ch)
}

export function isEventChannel(ch: unknown): ch is EventChannel {
  return typeof ch === 'string' && hasOwn(EVENT_CHANNELS, ch)
}
