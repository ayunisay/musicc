import type { LyricLine } from './types'

const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const LEADING_STAMPS = /^\s*(?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+/
const OFFSET = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/i
const TAG = /^\s*\[[a-z#]+:[^\]]*\]\s*$/i

/**
 * Lirik teks → baris. Format LRC ("[01:02.34]teks", boleh beberapa cap waktu per baris, [offset:ms])
 * → baris bercap waktu, urut waktu. Tanpa cap waktu sama sekali → teks biasa (timeMs null).
 */
export function parseLyrics(raw: string): { synced: boolean; lines: LyricLine[] } {
  const src = raw.replace(/^\uFEFF/, '').split(/\r?\n/)
  let offset = 0
  const timed: LyricLine[] = []
  const plain: LyricLine[] = []

  for (const line of src) {
    const off = OFFSET.exec(line)
    if (off) {
      offset = Number(off[1])
      continue
    }
    const lead = LEADING_STAMPS.exec(line)
    if (lead) {
      const text = line.slice(lead[0].length).trim()
      for (const m of lead[0].matchAll(STAMP)) {
        const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0
        const ms = (Number(m[1]) * 60 + Number(m[2])) * 1000 + frac
        timed.push({ timeMs: ms, text })
      }
    } else if (!TAG.test(line)) {
      plain.push({ timeMs: null, text: line.trim() })
    }
  }

  if (timed.length > 0) {
    // offset positif = lirik muncul lebih awal (konvensi LRC)
    const lines = timed
      .map((l) => ({ timeMs: Math.max(0, l.timeMs! - offset), text: l.text }))
      .sort((a, b) => a.timeMs - b.timeMs)
    return { synced: true, lines }
  }

  let a = 0
  let b = plain.length
  while (a < b && plain[a].text === '') a++
  while (b > a && plain[b - 1].text === '') b--
  return { synced: false, lines: plain.slice(a, b) }
}

/** Indeks baris yang sedang dinyanyikan pada waktu `ms`; -1 sebelum baris pertama. */
export function activeLine(lines: LyricLine[], ms: number): number {
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if ((lines[mid].timeMs ?? Infinity) <= ms) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}
