/**
 * Kontrak URL media. Main me-resolve id → path; renderer tidak pernah tahu path asli file.
 *   musicc-media://track/<trackId>              file lagu (tahap 0.5)
 *   musicc-media://cover/<albumId>?k=<coverKey> thumbnail cover album (tahap 0.7)
 */
export const MEDIA_SCHEME = 'musicc-media'

export function trackUrl(trackId: number): string {
  return `${MEDIA_SCHEME}://track/${trackId}`
}

/** `coverKey` berubah setiap thumbnail dibuat ulang, jadi URL lama tidak tersangkut di cache. */
export function coverUrl(albumId: number, coverKey: string): string {
  return `${MEDIA_SCHEME}://cover/${albumId}?k=${encodeURIComponent(coverKey)}`
}

function parseIdUrl(url: string, host: 'track' | 'cover'): number | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== `${MEDIA_SCHEME}:` || u.hostname !== host) return null
  const m = /^\/(\d{1,15})\/?$/.exec(u.pathname)
  if (!m) return null
  const id = Number(m[1])
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** Mengembalikan trackId dari URL media, atau null bila bentuknya tidak valid. */
export function parseTrackUrl(url: string): number | null {
  return parseIdUrl(url, 'track')
}

/** Mengembalikan albumId dari URL cover, atau null bila bentuknya tidak valid. */
export function parseCoverUrl(url: string): number | null {
  return parseIdUrl(url, 'cover')
}
