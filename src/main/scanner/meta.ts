import type { ReadMetaResult, TrackMeta } from './types'

// music-metadata hanya tersedia sebagai ESM. import() dinamis tetap jalan dari bundle CommonJS main.
type MusicMetadata = typeof import('music-metadata')
let mm: Promise<MusicMetadata> | null = null
const loadMusicMetadata = (): Promise<MusicMetadata> => (mm ??= import('music-metadata'))

const str = (v: string | undefined | null): string | null => {
  const s = v?.trim()
  return s ? s : null
}

const int = (v: number | undefined | null): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null

/** Membaca tag + info format. Gagal parse atau tanpa codec → ok: false (status lagu 'error'). */
export async function readMeta(path: string): Promise<ReadMetaResult> {
  try {
    const { parseFile } = await loadMusicMetadata()
    const { common, format } = await parseFile(path, { skipCovers: true })
    if (!format.codec) return { ok: false, error: 'Format audio tidak dikenali' }

    const meta: TrackMeta = {
      title: str(common.title),
      artist: str(common.artist),
      albumArtist: str(common.albumArtist),
      album: str(common.album),
      genre: str(common.genres?.[0]),
      trackNo: int(common.trackNumber),
      discNo: int(common.discNumber),
      year: int(common.year),
      durationMs: typeof format.duration === 'number' ? Math.round(format.duration * 1000) : null,
      codec: str(format.codec),
      sampleRate: int(format.sampleRate),
      bitrate: int(format.bitrate)
    }
    return { ok: true, meta }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Gambar cover yang tertanam di tag (front cover bila ada); null bila tidak ada. */
export async function readPicture(path: string): Promise<Uint8Array | null> {
  const { parseFile, selectCover } = await loadMusicMetadata()
  const { common } = await parseFile(path, { duration: false, skipPostHeaders: true })
  return selectCover(common.picture)?.data ?? null
}
