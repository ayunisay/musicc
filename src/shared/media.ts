/**
 * Kontrak URL media: renderer memutar lagu lewat `musicc-media://track/<trackId>`.
 * Main me-resolve id → path. Renderer tidak pernah tahu path asli file.
 */
export const MEDIA_SCHEME = 'musicc-media'

export function trackUrl(trackId: number): string {
  return `${MEDIA_SCHEME}://track/${trackId}`
}

/** Mengembalikan trackId dari URL media, atau null bila bentuknya tidak valid. */
export function parseTrackUrl(url: string): number | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== `${MEDIA_SCHEME}:` || u.hostname !== 'track') return null
  const m = /^\/(\d{1,15})\/?$/.exec(u.pathname)
  if (!m) return null
  const id = Number(m[1])
  return Number.isSafeInteger(id) && id > 0 ? id : null
}
