/** 75 → "1:15", 3725 → "1:02:05". */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Total durasi: 4.380.000 ms → "1 j 13 mnt", 300.000 → "5 mnt". */
export function formatTotal(ms: number): string {
  const min = Math.round(ms / 60_000)
  if (min < 60) return `${min} mnt`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} j ${m} mnt` : `${h} j`
}

export function plural(n: number, word: string): string {
  return `${n.toLocaleString('id-ID')} ${word}`
}
