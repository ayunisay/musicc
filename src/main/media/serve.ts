import { createReadStream } from 'fs'
import { readFile, stat } from 'fs/promises'
import { extname } from 'path'
import { Readable } from 'stream'
import type { DB } from '../db/connection'
import { parseCoverUrl, parseTrackUrl } from '../../shared/media'
import { thumbPath } from '../covers/covers'

const CONTENT_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav'
}

export function contentTypeFor(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

export type ByteRange = { start: number; end: number } // inklusif

/**
 * Mengurai header Range (RFC 9110) untuk file berukuran `size`.
 * - null          → tidak ada Range / bentuk tidak dikenal → kirim seluruh file (200)
 * - 'unsatisfiable' → di luar ukuran file (416)
 * Multi-range tidak didukung; hanya range pertama yang dipakai.
 */
export function parseRange(
  header: string | null,
  size: number
): ByteRange | null | 'unsatisfiable' {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return null

  let start: number
  let end: number
  if (m[1] === '') {
    // suffix: N byte terakhir
    const suffix = Number(m[2])
    if (suffix === 0) return 'unsatisfiable'
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (start >= size || start > end) return 'unsatisfiable'
  return { start, end }
}

const CORS = {
  // Web Audio membisukan media lintas-origin tanpa CORS (renderer berjalan di origin lain).
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
}

const text = (status: number, body: string, extra: Record<string, string> = {}): Response =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS, ...extra }
  })

/** Menyajikan file lagu untuk `musicc-media://track/<id>`, dengan dukungan Range (untuk seek). */
export async function serveTrack(db: DB, request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Method not allowed')

  const trackId = parseTrackUrl(request.url)
  if (trackId === null) return text(400, 'URL media tidak valid')

  const row = db
    .prepare("SELECT path FROM tracks WHERE id = ? AND status <> 'missing'")
    .get(trackId) as { path: string } | undefined
  if (!row) return text(404, 'Lagu tidak ditemukan')

  let size: number
  try {
    const s = await stat(row.path)
    if (!s.isFile()) return text(404, 'File lagu tidak ditemukan')
    size = s.size
  } catch {
    return text(404, 'File lagu tidak ditemukan di disk')
  }

  const range = parseRange(request.headers.get('range'), size)
  if (range === 'unsatisfiable')
    return text(416, 'Range tidak valid', { 'Content-Range': `bytes */${size}` })

  const { start, end } = range ?? { start: 0, end: size - 1 }
  const headers: Record<string, string> = {
    'Content-Type': contentTypeFor(row.path),
    'Content-Length': String(size === 0 ? 0 : end - start + 1),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    ...CORS
  }
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`

  const body =
    request.method === 'HEAD' || size === 0
      ? null
      : (Readable.toWeb(createReadStream(row.path, { start, end })) as ReadableStream<Uint8Array>)

  return new Response(body, { status: range ? 206 : 200, headers })
}

/** Menyajikan thumbnail untuk `musicc-media://cover/<albumId>?k=<key>`. */
export async function serveCover(db: DB, coversDir: string, request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Method not allowed')
  const albumId = parseCoverUrl(request.url)
  if (albumId === null) return text(400, 'URL cover tidak valid')

  const name = db.prepare('SELECT cover_path FROM albums WHERE id = ?').pluck().get(albumId) as
    string | null | undefined
  const path = name ? thumbPath(coversDir, name) : null
  if (!path) return text(404, 'Album tanpa cover')

  let data: Buffer
  try {
    data = await readFile(path)
  } catch {
    return text(404, 'File cover tidak ditemukan')
  }
  return new Response(request.method === 'HEAD' ? null : new Uint8Array(data), {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(data.length),
      // URL memuat coverKey yang berubah tiap thumbnail dibuat ulang → aman di-cache lama.
      'Cache-Control': 'public, max-age=31536000, immutable',
      ...CORS
    }
  })
}

/** Router protokol: host menentukan jenis sumber daya. */
export function serveMedia(db: DB, coversDir: string, request: Request): Promise<Response> {
  let host: string
  try {
    host = new URL(request.url).hostname
  } catch {
    return Promise.resolve(text(400, 'URL media tidak valid'))
  }
  if (host === 'track') return serveTrack(db, request)
  if (host === 'cover') return serveCover(db, coversDir, request)
  return Promise.resolve(text(404, 'Sumber daya tidak dikenal'))
}
