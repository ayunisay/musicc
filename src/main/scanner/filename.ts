/**
 * Menebak judul (+ artis bila bisa) dari nama file, untuk lagu yang TIDAK punya tag judul/artis.
 * Sasaran utamanya nama file hasil unduhan video, mis.
 *   "Xdinary Heroes 엑스디너리 히어로즈 FEELING NICE Lyrics Color Coded Han_Rom_Eng Uploader"
 *   → { artist: 'Xdinary Heroes', title: 'FEELING NICE' }
 *
 * Aturan (berurutan):
 * 1. '_' → spasi; nomor trek di depan ("01 - ", "03. ") dibuang.
 * 2. Kurung (), [], {}, 【】 berisi kata "sampah" (Official, MV, Lyrics, HD, …) atau hanya berisi
 *    aksara Korea/Jepang/Cina (nama alias) dibuang.
 * 3. Mulai dari kata sampah pertama di luar kurung (mis. "Lyrics", "Official Video") sampai akhir
 *    dibuang: sisanya biasanya keterangan + nama pengunggah.
 * 4. Pemisah artis–judul: judul dalam kutip (TWICE "FANCY", ARTIS「JUDUL」) → " - " / " – " / " | " →
 *    pola Latin · aksara Asia · Latin (nama artis dalam dua aksara lalu judul).
 * Hasil kosong → kembali ke nama file apa adanya, jadi judul tidak pernah kosong.
 */

export interface FileNameGuess {
  title: string
  artist: string | null
}

const NOISE = [
  'official',
  'm\\/v',
  'mv',
  'music\\s+video',
  'lyrics?',
  'lyric\\s+video',
  'audio',
  'visuali[sz]er',
  'color\\s+coded',
  'han\\s*\\/?\\s*rom\\s*\\/?\\s*eng',
  'eng\\s*sub',
  'indo\\s*sub',
  'sub\\s*indo',
  'full\\s+album',
  'downloaded\\s+by',
  '가사',
  'live\\s+clip',
  '4k',
  'hd',
  'hq',
  '320\\s*kbps'
].join('|')

const NOISE_WORD = new RegExp(`(?<![\\p{L}\\p{N}])(?:${NOISE})(?![\\p{L}\\p{N}])`, 'iu')
const ASIAN = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const ONLY_ASIAN =
  /^[\s\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{P}]+$/u
const BRACKETS = /\(([^()]*)\)|\[([^[\]]*)\]|\{([^{}]*)\}|【([^【】]*)】/gu
const QUOTED = /^(.+?)\s*(?:"([^"]+)"|“([^”]+)”|'([^']+)'|‘([^’]+)’|「([^」]+)」|『([^』]+)』)/u
const SEPARATOR = /\s+[-–—|]\s+|\s*[–—|]\s*/u

const tidy = (s: string): string =>
  s
    .replace(/\s+/gu, ' ')
    .replace(/^[\s\-–—|:,.]+|[\s\-–—|:,]+$/gu, '')
    .trim()

export function guessFromFileName(
  baseName: string,
  knownArtists: readonly string[] = []
): FileNameGuess {
  const fallback = { title: baseName, artist: null }

  let s = baseName.replace(/_/g, ' ')
  s = s.replace(/^\s*\d{1,3}\s*(?:[.)\-–]\s*|\s+-\s+)/u, '')

  s = s.replace(BRACKETS, (whole, ...groups: (string | undefined)[]) => {
    const inner = groups.slice(0, 4).find((g) => g !== undefined) ?? ''
    return NOISE_WORD.test(inner) || ONLY_ASIAN.test(inner) ? ' ' : whole
  })

  const noise = NOISE_WORD.exec(s)
  let rest = ''
  if (noise && noise.index > 0) {
    rest = s.slice(noise.index)
    s = s.slice(0, noise.index)
  }
  s = tidy(s)
  if (!s) return fallback

  const q = QUOTED.exec(s)
  if (q) {
    const title = tidy(q.slice(2).find((g) => g !== undefined) ?? '')
    const artist = tidy(q[1])
    if (title) return { title, artist: artist || null }
  }

  const parts = s.split(SEPARATOR).map(tidy).filter(Boolean)
  if (parts.length >= 2) return { artist: parts[0], title: parts.slice(1).join(' - ') }

  // Latin · Asia · Latin, mis. "Xdinary Heroes 엑스디너리 히어로즈 FEELING NICE".
  const runs: { asian: boolean; words: string[] }[] = []
  for (const w of s.split(' ')) {
    const asian = ASIAN.test(w)
    const last = runs.at(-1)
    if (last && last.asian === asian) last.words.push(w)
    else runs.push({ asian, words: [w] })
  }
  if (runs.length === 3 && !runs[0].asian && runs[1].asian && !runs[2].asian) {
    return { artist: runs[0].words.join(' '), title: runs[2].words.join(' ') }
  }

  // Judul diulang di bagian buangan, mis. "Artis Judul Lyrics 아티스 Judul 가사": judul = ekor
  // terpanjang yang muncul lagi di sana, artis = sisanya di depan.
  const words = s.split(' ')
  if (rest) {
    const hay = ` ${rest.toLowerCase().replace(/\s+/gu, ' ')} `
    const has = (ws: string[]): boolean => hay.includes(` ${ws.join(' ').toLowerCase()} `)
    for (let k = 1; k < words.length; k++) {
      if (has(words.slice(k)))
        return { artist: words.slice(0, k).join(' '), title: words.slice(k).join(' ') }
    }
    // Hanya awal judul yang diulang, mis. "Artis Judul Sub Lyrics 아티스 Judul 가사":
    // judul = "Judul (Sub)".
    for (let k = 1; k < words.length; k++) {
      let j = words.length - 1
      while (j > k && !has(words.slice(k, j))) j--
      if (j > k) {
        const main = words.slice(k, j).join(' ')
        const sub = words.slice(j).join(' ')
        return { artist: words.slice(0, k).join(' '), title: `${main} (${sub})` }
      }
    }
  }

  // Diawali nama artis yang sudah dikenal di pustaka.
  const lower = s.toLowerCase()
  const known = [...knownArtists].sort((a, b) => b.length - a.length)
  for (const a of known) {
    if (a.length >= 2 && lower.startsWith(`${a.toLowerCase()} `)) {
      return { artist: a, title: s.slice(a.length).trim() }
    }
  }

  return { title: s, artist: null }
}

/** Judul yang kelihatan seperti judul video (ada "Lyrics", "MV", "Downloaded by", …). */
export function isMessyTitle(title: string): boolean {
  return NOISE_WORD.test(title)
}

/**
 * Judul + artis akhir sebuah lagu. Tag judul yang bersih tidak diubah. Tag judul yang berantakan
 * (judul video dari pengunduh) dirapikan, dan artis hasil tebakan menggantikan tag artis (biasanya
 * nama pengunggah). Tanpa tag judul → tebak dari nama file; tag artis yang ada tetap dipakai.
 */
export function tidyTrack(
  tag: { title: string | null; artist: string | null },
  fileBase: string,
  knownArtists: readonly string[] = []
): FileNameGuess {
  const fromTag = tag.title !== null && tag.title !== fileBase
  if (fromTag && !isMessyTitle(tag.title!)) return { title: tag.title!, artist: tag.artist }
  const g = guessFromFileName(fromTag ? tag.title! : fileBase, knownArtists)
  return { title: g.title, artist: fromTag ? (g.artist ?? tag.artist) : (tag.artist ?? g.artist) }
}
