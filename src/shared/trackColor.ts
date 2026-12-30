import { normalize } from './normalize'

/**
 * Warna app mengikuti lagu (docs/specs/warna-lagu.md). Yang dihitung hanya rona (0–359);
 * terang dan pekatnya dikunci di main.css supaya teks selalu terbaca di tema terang maupun gelap.
 */

/** Rona tetap dari judul + artis: lagu yang sama selalu mendapat warna yang sama. */
export function hueFromText(title: string, artist: string): number {
  const s = `${normalize(title)}\n${normalize(artist)}`
  let h = 0x811c9dc5 // FNV-1a
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  // Aduk akhir, supaya judul yang mirip tidak mendapat warna yang berdekatan.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) % 360
}

const BUCKETS = 24
/** Bobot warna rata-rata per piksel minimum; di bawah ini gambar dianggap hitam-putih. */
const MIN_COLOR = 0.03

/** Rona OKLab paling dominan dari piksel RGBA; null bila gambarnya nyaris tanpa warna. */
export function hueFromPixels(px: ArrayLike<number>): number | null {
  const sumA = new Array<number>(BUCKETS).fill(0)
  const sumB = new Array<number>(BUCKETS).fill(0)
  const weight = new Array<number>(BUCKETS).fill(0)
  let count = 0
  let total = 0
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] < 128) continue
    count++
    const [a, b] = oklabAB(px[i], px[i + 1], px[i + 2])
    const chroma = Math.hypot(a, b)
    if (chroma < 0.02) continue
    const k = Math.floor((toHue(a, b) / 360) * BUCKETS) % BUCKETS
    sumA[k] += a
    sumB[k] += b
    weight[k] += chroma
    total += chroma
  }
  if (count === 0 || total / count < MIN_COLOR) return null
  const best = weight.indexOf(Math.max(...weight))
  return Math.round(toHue(sumA[best], sumB[best])) % 360
}

/** Rona `to` yang terdekat dari `from` (boleh di luar 0–359), agar transisi tidak memutar jauh. */
export function nearestHue(from: number, to: number): number {
  const delta = ((((to - from) % 360) + 540) % 360) - 180
  return from + delta
}

function toHue(a: number, b: number): number {
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
}

/** Komponen a/b OKLab dari sRGB 0–255: ruang warna yang sama dengan oklch() di CSS. */
function oklabAB(r8: number, g8: number, b8: number): [number, number] {
  const lin = (v: number): number => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const r = lin(r8)
  const g = lin(g8)
  const b = lin(b8)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}
