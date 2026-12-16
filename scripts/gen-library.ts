/**
 * Generator pustaka musik dummy (tahap 0.3).
 *
 *   node scripts/gen-library.ts <outDir> [--count 5000] [--seed 1] [--seconds 1]
 *
 * Menghasilkan MP3 hening yang valid (MPEG-1 Layer III, 128 kbps, 44.1 kHz, mono) dengan tag ID3v2.3,
 * tersusun <Artis>/<Album>/<NN - Judul>.mp3. Deterministik untuk seed yang sama.
 * Tanpa dependensi eksternal (tidak butuh ffmpeg).
 *
 * Kasus tepi yang sengaja dibuat (bila count >= 50):
 *   ~2% tanpa tag sama sekali · ~1% file rusak (byte acak) · ~1% salinan identik di folder _duplikat
 *   · nama dengan aksen/Unicode · album kompilasi (album artist ≠ artist)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface DummyTags {
  title?: string
  artist?: string
  albumArtist?: string
  album?: string
  genre?: string
  track?: number
  trackTotal?: number
  year?: number
}

// ---------- MP3 ----------

// Header frame: sync 0xFFF, MPEG-1, Layer III, tanpa CRC | 128 kbps, 44.1 kHz, tanpa padding | mono.
const FRAME_HEADER = Buffer.from([0xff, 0xfb, 0x90, 0xc4])
const FRAME_BYTES = Math.floor((144 * 128_000) / 44_100) // 417
const SAMPLES_PER_FRAME = 1152

/** Satu frame hening: header + side info & main data nol semua. */
function silentFrame(): Buffer {
  const frame = Buffer.alloc(FRAME_BYTES)
  FRAME_HEADER.copy(frame, 0)
  return frame
}

function syncsafe(n: number): Buffer {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])
}

/** Frame teks ID3v2.3, encoding UTF-16 dengan BOM (aman untuk Unicode). */
function textFrame(id: string, text: string): Buffer {
  const body = Buffer.concat([Buffer.from([0x01, 0xff, 0xfe]), Buffer.from(text, 'utf16le')])
  const header = Buffer.alloc(10)
  header.write(id, 0, 'latin1')
  header.writeUInt32BE(body.length, 4)
  return Buffer.concat([header, body])
}

export function buildId3(tags: DummyTags): Buffer {
  const frames: Buffer[] = []
  if (tags.title) frames.push(textFrame('TIT2', tags.title))
  if (tags.artist) frames.push(textFrame('TPE1', tags.artist))
  if (tags.albumArtist) frames.push(textFrame('TPE2', tags.albumArtist))
  if (tags.album) frames.push(textFrame('TALB', tags.album))
  if (tags.genre) frames.push(textFrame('TCON', tags.genre))
  if (tags.track) {
    frames.push(
      textFrame('TRCK', tags.trackTotal ? `${tags.track}/${tags.trackTotal}` : `${tags.track}`)
    )
  }
  if (tags.year) frames.push(textFrame('TYER', String(tags.year)))
  if (frames.length === 0) return Buffer.alloc(0)

  const body = Buffer.concat(frames)
  const header = Buffer.concat([
    Buffer.from('ID3', 'latin1'),
    Buffer.from([3, 0, 0]),
    syncsafe(body.length)
  ])
  return Buffer.concat([header, body])
}

/** Audio hening sepanjang `seconds`. `variant` mengubah sedikit byte supaya tiap lagu unik (fingerprint beda). */
export function buildAudio(seconds: number, variant: number): Buffer {
  const frameCount = Math.max(1, Math.round((seconds * 44_100) / SAMPLES_PER_FRAME))
  const frame = silentFrame()
  const audio = Buffer.alloc(frameCount * FRAME_BYTES)
  for (let i = 0; i < frameCount; i++) frame.copy(audio, i * FRAME_BYTES)
  // 4 byte varian di akhir frame pertama = ancillary data (diabaikan decoder karena part2_3_length = 0),
  // cukup untuk membuat isi audio tiap file berbeda.
  audio.writeUInt32BE(variant >>> 0, FRAME_BYTES - 4)
  return audio
}

export function buildMp3(tags: DummyTags, seconds = 1, variant = 0): Buffer {
  return Buffer.concat([buildId3(tags), buildAudio(seconds, variant)])
}

// ---------- data acak deterministik ----------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SYLLABLES = [
  'ka',
  'lo',
  'mi',
  'ra',
  'ne',
  'su',
  'ta',
  'vo',
  'zé',
  'rö',
  'ña',
  'lí',
  'ba',
  'do',
  'ki',
  'ma'
]
const WORDS = [
  'Night',
  'River',
  'Glass',
  'Echo',
  'Paper',
  'Velvet',
  'Sun',
  'Hollow',
  'Neon',
  'Drift',
  'Ember',
  'Silent',
  'Golden',
  'Static',
  'Ocean',
  'Café',
  'Déjà',
  'Lúz',
  'Ström',
  'Kaze'
]
const GENRES = [
  'Rock',
  'Pop',
  'Jazz',
  'Electronic',
  'Hip-Hop',
  'Classical',
  'Folk',
  'Ambient',
  'Dangdut'
]
const FS_UNSAFE = /[<>:"/\\|?*]/g

export interface GenerateOptions {
  outDir: string
  count: number
  seed?: number
  seconds?: number
}

export interface GenerateSummary {
  files: number
  tagged: number
  untagged: number
  corrupt: number
  duplicates: number
}

export function generateLibrary(opts: GenerateOptions): GenerateSummary {
  const rnd = mulberry32(opts.seed ?? 1)
  const seconds = opts.seconds ?? 1
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]
  const name = (): string => {
    const s = Array.from({ length: 2 + Math.floor(rnd() * 2) }, () => pick(SYLLABLES)).join('')
    return s[0].toUpperCase() + s.slice(1)
  }
  const phrase = (n: number): string => Array.from({ length: n }, () => pick(WORDS)).join(' ')
  const safe = (s: string): string => s.replace(FS_UNSAFE, '_')

  const edgeCases = opts.count >= 50
  const summary: GenerateSummary = { files: 0, tagged: 0, untagged: 0, corrupt: 0, duplicates: 0 }
  let variant = 0
  let produced = 0

  while (produced < opts.count) {
    const isCompilation = edgeCases && rnd() < 0.05
    const albumArtist = isCompilation ? 'Various Artists' : `${name()} ${name()}`
    const album = phrase(1 + Math.floor(rnd() * 3))
    const year = 1970 + Math.floor(rnd() * 56)
    const genre = pick(GENRES)
    const trackTotal = Math.min(4 + Math.floor(rnd() * 12), opts.count - produced)
    const dir = join(opts.outDir, safe(albumArtist), safe(`${album} (${year})`))
    mkdirSync(dir, { recursive: true })

    for (let track = 1; track <= trackTotal; track++, produced++) {
      const title = phrase(1 + Math.floor(rnd() * 4))
      const artist = isCompilation ? `${name()} ${name()}` : albumArtist
      const file = join(dir, `${String(track).padStart(2, '0')} - ${safe(title)}.mp3`)
      const roll = rnd()

      if (edgeCases && roll < 0.01) {
        // Teks ASCII: tidak pernah mengandung byte 0xFF, jadi tidak mungkin tertebak sebagai frame MPEG.
        // (Byte acak murni kadang memuat pola sync MPEG yang valid dan terbaca sebagai audio.)
        writeFileSync(file, Buffer.from(`bukan audio #${variant} `.repeat(128), 'latin1'))
        summary.corrupt++
      } else if (edgeCases && roll < 0.03) {
        writeFileSync(file, buildMp3({}, seconds, ++variant))
        summary.untagged++
      } else {
        const data = buildMp3(
          {
            title,
            artist,
            albumArtist: isCompilation ? albumArtist : undefined,
            album,
            genre,
            track,
            trackTotal,
            year
          },
          seconds,
          ++variant
        )
        writeFileSync(file, data)
        summary.tagged++
        if (edgeCases && roll > 0.99) {
          const dupDir = join(opts.outDir, '_duplikat')
          mkdirSync(dupDir, { recursive: true })
          writeFileSync(join(dupDir, `${variant} - ${safe(title)}.mp3`), data)
          summary.duplicates++
          summary.files++
        }
      }
      summary.files++
    }
  }
  return summary
}

// ---------- CLI ----------

function parseArgs(argv: string[]): GenerateOptions {
  const outDir = argv.find((a) => !a.startsWith('--'))
  const flag = (n: string, def: number): number => {
    const i = argv.indexOf(`--${n}`)
    const v = i >= 0 ? Number(argv[i + 1]) : def
    if (!Number.isFinite(v) || v <= 0) throw new Error(`--${n} harus angka positif`)
    return v
  }
  if (!outDir) {
    throw new Error(
      'Pemakaian: node scripts/gen-library.ts <outDir> [--count 5000] [--seed 1] [--seconds 1]'
    )
  }
  return { outDir, count: flag('count', 5000), seed: flag('seed', 1), seconds: flag('seconds', 1) }
}

if (process.argv[1]?.endsWith('gen-library.ts')) {
  const opts = parseArgs(process.argv.slice(2))
  const started = Date.now()
  const s = generateLibrary(opts)
  console.log(
    `${s.files} file di ${opts.outDir} (${Date.now() - started} ms): ` +
      `${s.tagged} bertag, ${s.untagged} tanpa tag, ${s.corrupt} rusak, ${s.duplicates} duplikat`
  )
}
