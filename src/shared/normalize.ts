/**
 * Normalisasi teks untuk kolom `*_norm` dan indeks pencarian.
 * Wajib deterministik dan dipakai di semua tempat yang membandingkan teks.
 *
 * 1. Unicode NFKD  2. hapus combining mark  3. lowercase
 * 4. tanda baca/simbol → spasi  5. ringkas whitespace + trim
 */
export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}
