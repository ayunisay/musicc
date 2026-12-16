import { nativeImage } from 'electron'
import { THUMB_SIZE } from './covers'

/**
 * Memperkecil gambar cover ke maks THUMB_SIZE px (sisi terpanjang) dan menyimpannya sebagai JPEG.
 * nativeImage hanya bisa membaca PNG & JPEG (electron.d.ts: createFromBuffer "Tries to decode as
 * PNG or JPEG"); format lain (WebP, GIF, BMP) → null → album dianggap tanpa cover.
 */
export function makeThumb(image: Uint8Array): Uint8Array | null {
  const img = nativeImage.createFromBuffer(
    Buffer.from(image.buffer, image.byteOffset, image.length)
  )
  if (img.isEmpty()) return null
  const { width, height } = img.getSize()
  if (width === 0 || height === 0) return null
  const scale = Math.min(1, THUMB_SIZE / Math.max(width, height))
  const out =
    scale < 1
      ? img.resize({
          width: Math.max(1, Math.round(width * scale)),
          height: Math.max(1, Math.round(height * scale)),
          quality: 'better'
        })
      : img
  return out.toJPEG(85)
}
