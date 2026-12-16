export const AUDIO_EXTENSIONS = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wav'])

export interface FileEntry {
  path: string
  size: number
  mtimeMs: number
}

export interface TrackMeta {
  title: string | null
  artist: string | null
  albumArtist: string | null
  album: string | null
  genre: string | null
  trackNo: number | null
  discNo: number | null
  year: number | null
  durationMs: number | null
  codec: string | null
  sampleRate: number | null
  bitrate: number | null
}

export type ReadMetaResult = { ok: true; meta: TrackMeta } | { ok: false; error: string }

export interface ScanProgress {
  phase: 'walking' | 'reading' | 'done'
  scanned: number
  total: number | null
}

/** Dependensi I/O yang bisa diganti di tes. */
export interface ScanDeps {
  readMeta(path: string): Promise<ReadMetaResult>
  fingerprint(path: string, size: number): Promise<string>
  fileExists(path: string): Promise<boolean>
  now(): number
  onProgress?(p: ScanProgress): void
}

export interface ScanResult {
  added: number[]
  updated: number[]
  missing: number[]
  unchanged: number
  errors: number
  /** Subfolder yang gagal dibaca (izin, dsb.). */
  unreadableDirs: string[]
}
