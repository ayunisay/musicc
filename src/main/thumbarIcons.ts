import { deflateSync } from 'zlib'
import type { TrayCommand, TrayPlayback } from '../shared/types'

// Ikon tombol thumbnail taskbar (⏮ ⏯ ⏭) digambar di kode: tidak perlu file gambar tambahan, dan
// warnanya bisa mengikuti tema taskbar Windows (terang/gelap).

export type Glyph = 'prev' | 'play' | 'pause' | 'next'

type Pt = [number, number]
type Shape = { tri: [Pt, Pt, Pt] } | { rect: [number, number, number, number] }

/** Bentuk di kisi 16×16. */
const SHAPES: Record<Glyph, Shape[]> = {
  play: [
    {
      tri: [
        [5, 3],
        [13, 8],
        [5, 13]
      ]
    }
  ],
  pause: [{ rect: [4, 3, 7, 13] }, { rect: [9, 3, 12, 13] }],
  next: [
    {
      tri: [
        [3, 3],
        [10, 8],
        [3, 13]
      ]
    },
    { rect: [10.5, 3, 13, 13] }
  ],
  prev: [
    { rect: [3, 3, 5.5, 13] },
    {
      tri: [
        [13, 3],
        [6, 8],
        [13, 13]
      ]
    }
  ]
}

const side = (p: Pt, a: Pt, b: Pt): number =>
  (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

function inside(p: Pt, s: Shape): boolean {
  if ('rect' in s) {
    const [x0, y0, x1, y1] = s.rect
    return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1
  }
  const [a, b, c] = s.tri
  const d1 = side(p, a, b)
  const d2 = side(p, b, c)
  const d3 = side(p, c, a)
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
}

const SUPERSAMPLE = 4

/** Piksel RGBA (tidak premultiplied) ukuran `size`×`size`, tepi dihaluskan (4×4 sampel/piksel). */
export function glyphPixels(glyph: Glyph, size: number, rgb: [number, number, number]): Uint8Array {
  const out = new Uint8Array(size * size * 4)
  const scale = 16 / size
  const n = SUPERSAMPLE
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hits = 0
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const p: Pt = [(x + (sx + 0.5) / n) * scale, (y + (sy + 0.5) / n) * scale]
          if (SHAPES[glyph].some((s) => inside(p, s))) hits++
        }
      }
      const i = (y * size + x) * 4
      out[i] = rgb[0]
      out[i + 1] = rgb[1]
      out[i + 2] = rgb[2]
      out[i + 3] = Math.round((hits / (n * n)) * 255)
    }
  }
  return out
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** PNG RGBA 8-bit dari piksel mentah. */
export function encodePng(rgba: Uint8Array, width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0 // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(
      raw,
      y * (width * 4 + 1) + 1
    )
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

export interface ThumbarSpec {
  glyph: Glyph
  tooltip: string
  action: TrayCommand
  enabled: boolean
}

/** Tombol thumbnail taskbar: ⏮ ⏯ ⏭; ikon tengah ikut status putar, mati semua tanpa lagu. */
export function thumbarSpec(p: TrayPlayback): ThumbarSpec[] {
  return [
    { glyph: 'prev', tooltip: 'Sebelumnya', action: 'prev', enabled: p.hasTrack },
    p.playing
      ? { glyph: 'pause', tooltip: 'Jeda', action: 'toggle', enabled: p.hasTrack }
      : { glyph: 'play', tooltip: 'Putar', action: 'toggle', enabled: p.hasTrack },
    { glyph: 'next', tooltip: 'Berikutnya', action: 'next', enabled: p.hasTrack }
  ]
}
