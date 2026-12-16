import { createHash } from 'crypto'
import { open, type FileHandle } from 'fs/promises'

/**
 * Fingerprint = identitas lagu yang tetap sama saat file dipindah ATAU tag-nya diedit.
 *
 * Hanya bagian AUDIO yang di-hash: blok tag di depan (ID3v2, metadata FLAC) dan
 * ID3v1 di belakang dilewati, karena keduanya berubah saat pengguna mengedit tag.
 * Isi: sha1( panjang audio + 64 KiB pertama audio + 64 KiB terakhir audio ).
 *
 * Batasan v1: tag MP4/M4A (atom moov) dan APEv2 tidak dilewati, jadi mengedit tag
 * file jenis itu mengubah fingerprint-nya. Awalan 'v1:' memungkinkan ganti algoritma nanti.
 */
export const FINGERPRINT_VERSION = 'v1'
const CHUNK = 64 * 1024

async function readAt(fh: FileHandle, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length)
  const { bytesRead } = await fh.read(buf, 0, length, position)
  return buf.subarray(0, bytesRead)
}

const syncsafe = (b: Buffer, o: number): number =>
  ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)

/** Offset awal audio setelah blok tag di depan file. */
async function audioStart(fh: FileHandle, size: number): Promise<number> {
  const head = await readAt(fh, 0, 10)
  if (head.length >= 10 && head.toString('latin1', 0, 3) === 'ID3') {
    const hasFooter = (head[5] & 0x10) !== 0
    return 10 + syncsafe(head, 6) + (hasFooter ? 10 : 0)
  }
  if (head.length >= 4 && head.toString('latin1', 0, 4) === 'fLaC') {
    let pos = 4
    while (pos + 4 <= size) {
      const h = await readAt(fh, pos, 4)
      if (h.length < 4) break
      pos += 4 + ((h[1] << 16) | (h[2] << 8) | h[3])
      if (h[0] & 0x80) break // blok metadata terakhir
    }
    return pos
  }
  return 0
}

export async function fingerprintFile(path: string, size: number): Promise<string> {
  const fh = await open(path, 'r')
  try {
    let start = await audioStart(fh, size)
    let end = size
    if (size >= 128) {
      const tail = await readAt(fh, size - 128, 3)
      if (tail.toString('latin1') === 'TAG') end -= 128 // ID3v1
    }
    if (start >= end) {
      start = 0
      end = size
    }

    const len = end - start
    const headLen = Math.min(CHUNK, len)
    const tailLen = Math.min(CHUNK, len - headLen)

    const hash = createHash('sha1').update(`${len}:`)
    hash.update(await readAt(fh, start, headLen))
    if (tailLen > 0) hash.update(await readAt(fh, end - tailLen, tailLen))
    return `${FINGERPRINT_VERSION}:${hash.digest('hex')}`
  } finally {
    await fh.close()
  }
}
