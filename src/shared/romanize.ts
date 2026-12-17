/**
 * Romanisasi dasar tanpa kamus:
 * - Korea (Hangul): Romanisasi Revisi per suku kata + perpindahan konsonan akhir ke suku kata
 *   berikutnya yang diawali ㅇ (연음). Perubahan bunyi lain (asimilasi nasal, dsb.) belum.
 * - Jepang: hiragana/katakana → Hepburn. Kanji dibiarkan apa adanya (butuh kamus).
 */

const INITIAL = [
  'g',
  'kk',
  'n',
  'd',
  'tt',
  'r',
  'm',
  'b',
  'pp',
  's',
  'ss',
  '',
  'j',
  'jj',
  'ch',
  'k',
  't',
  'p',
  'h'
]
const MEDIAL = [
  'a',
  'ae',
  'ya',
  'yae',
  'eo',
  'e',
  'yeo',
  'ye',
  'o',
  'wa',
  'wae',
  'oe',
  'yo',
  'u',
  'wo',
  'we',
  'wi',
  'yu',
  'eu',
  'ui',
  'i'
]
// Bunyi konsonan akhir bila berdiri sendiri.
const FINAL = [
  '',
  'k',
  'k',
  'k',
  'n',
  'n',
  'n',
  't',
  'l',
  'k',
  'm',
  'l',
  'l',
  'l',
  'p',
  'l',
  'm',
  'p',
  'p',
  't',
  't',
  'ng',
  't',
  't',
  'k',
  't',
  'p',
  't'
]
// Konsonan akhir di depan suku kata berawalan ㅇ: [yang tinggal, yang pindah ke depan vokal].
const LINK: Record<number, [string, string]> = {
  1: ['', 'g'],
  2: ['', 'kk'],
  3: ['k', 's'],
  4: ['', 'n'],
  5: ['n', 'j'],
  6: ['n', ''],
  7: ['', 'd'],
  8: ['', 'r'],
  9: ['l', 'g'],
  10: ['l', 'm'],
  11: ['l', 'b'],
  12: ['l', 's'],
  13: ['l', 't'],
  14: ['l', 'p'],
  15: ['l', ''],
  16: ['', 'm'],
  17: ['', 'b'],
  18: ['p', 's'],
  19: ['', 's'],
  20: ['', 'ss'],
  22: ['', 'j'],
  23: ['', 'ch'],
  24: ['', 'k'],
  25: ['', 't'],
  26: ['', 'p'],
  27: ['', '']
}
const SILENT = 11 // ㅇ di awal suku kata

const syllable = (ch: string): [number, number, number] | null => {
  const c = ch.charCodeAt(0) - 0xac00
  return c >= 0 && c < 11172 ? [Math.floor(c / 588), Math.floor((c % 588) / 28), c % 28] : null
}

export function romanizeHangul(text: string): string {
  const chars = [...text]
  let out = ''
  let carry: string | null = null // konsonan yang pindah ke suku kata ini
  for (let i = 0; i < chars.length; i++) {
    const s = syllable(chars[i])
    if (!s) {
      out += chars[i]
      carry = null
      continue
    }
    const [ini, med, fin] = s
    const next = i + 1 < chars.length ? syllable(chars[i + 1]) : null
    out += (carry ?? INITIAL[ini]) + MEDIAL[med]
    carry = null
    if (fin === 0) continue
    if (next && next[0] === SILENT && LINK[fin]) {
      out += LINK[fin][0]
      carry = LINK[fin][1]
    } else if (fin === 8 && next && next[0] === 5) {
      out += 'l'
      carry = 'l' // ㄹ + ㄹ → ll
    } else {
      out += FINAL[fin]
    }
  }
  return out
}

const KANA: Record<string, string> = {
  あ: 'a',
  い: 'i',
  う: 'u',
  え: 'e',
  お: 'o',
  か: 'ka',
  き: 'ki',
  く: 'ku',
  け: 'ke',
  こ: 'ko',
  さ: 'sa',
  し: 'shi',
  す: 'su',
  せ: 'se',
  そ: 'so',
  た: 'ta',
  ち: 'chi',
  つ: 'tsu',
  て: 'te',
  と: 'to',
  な: 'na',
  に: 'ni',
  ぬ: 'nu',
  ね: 'ne',
  の: 'no',
  は: 'ha',
  ひ: 'hi',
  ふ: 'fu',
  へ: 'he',
  ほ: 'ho',
  ま: 'ma',
  み: 'mi',
  む: 'mu',
  め: 'me',
  も: 'mo',
  や: 'ya',
  ゆ: 'yu',
  よ: 'yo',
  ら: 'ra',
  り: 'ri',
  る: 'ru',
  れ: 're',
  ろ: 'ro',
  わ: 'wa',
  ゐ: 'i',
  ゑ: 'e',
  を: 'o',
  ん: 'n',
  が: 'ga',
  ぎ: 'gi',
  ぐ: 'gu',
  げ: 'ge',
  ご: 'go',
  ざ: 'za',
  じ: 'ji',
  ず: 'zu',
  ぜ: 'ze',
  ぞ: 'zo',
  だ: 'da',
  ぢ: 'ji',
  づ: 'zu',
  で: 'de',
  ど: 'do',
  ば: 'ba',
  び: 'bi',
  ぶ: 'bu',
  べ: 'be',
  ぼ: 'bo',
  ぱ: 'pa',
  ぴ: 'pi',
  ぷ: 'pu',
  ぺ: 'pe',
  ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a',
  ぃ: 'i',
  ぅ: 'u',
  ぇ: 'e',
  ぉ: 'o',
  ゃ: 'ya',
  ゅ: 'yu',
  ょ: 'yo',
  ゎ: 'wa'
}
const SMALL_Y = new Set(['ゃ', 'ゅ', 'ょ'])
const SMALL_V = new Set(['ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ'])

const toHiragana = (ch: string): string => {
  const c = ch.charCodeAt(0)
  return c >= 0x30a1 && c <= 0x30f6 ? String.fromCharCode(c - 0x60) : ch
}

export function romanizeKana(text: string): string {
  const chars = [...text].map(toHiragana)
  let out = ''
  let double = false
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    if (ch === 'っ') {
      double = true
      continue
    }
    if (ch === 'ー') {
      const v = /[aeiou](?=[^aeiou]*$)/.exec(out)
      if (v) out += v[0]
      continue
    }
    let r = KANA[ch]
    if (r === undefined) {
      out += ch
      double = false
      continue
    }
    const next = chars[i + 1]
    if (next && SMALL_Y.has(next) && r.endsWith('i') && r.length > 1) {
      // きゃ → kya, しゃ → sha, ちゃ → cha, じゃ → ja
      const base = r.slice(0, -1)
      const y = KANA[next]
      r = /(sh|ch|j)$/.test(base) ? base + y.slice(1) : base + y
      i++
    } else if (next && SMALL_V.has(next) && r.length > 1) {
      r = r.replace(/[aeiou]$/, '') + KANA[next] // ファ → fa, ティ → ti
      i++
    }
    if (double) {
      out += r.startsWith('ch') ? 't' : r[0]
      double = false
    }
    out += r
  }
  return out
}

const HANGUL = /[\uac00-\ud7a3]/
const KANA_RE = /[\u3041-\u3096\u30a1-\u30fa\u30fc]/

/** Romanisasi satu baris; null bila tidak ada Hangul/kana (baris sudah Latin, atau hanya kanji). */
export function romanizeLine(text: string): string | null {
  const hasHangul = HANGUL.test(text)
  const hasKana = KANA_RE.test(text)
  if (!hasHangul && !hasKana) return null
  let r = text
  if (hasHangul) r = romanizeHangul(r)
  if (hasKana) r = romanizeKana(r)
  return r
}
