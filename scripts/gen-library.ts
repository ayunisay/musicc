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
 *
 * Cover (tahap 0.7), per album bergiliran: 3/5 tertanam di tag (PNG), 1/5 file cover.png di folder,
 * 1/5 tanpa cover.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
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
  /** PNG/JPEG yang ditanam sebagai frame APIC (front cover). */
  picture?: Buffer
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

/** Frame APIC ID3v2.3: encoding latin1, mime, tipe 3 (front cover), deskripsi kosong. */
function apicFrame(image: Buffer): Buffer {
  const mime = image[0] === 0x89 ? 'image/png' : 'image/jpeg'
  const body = Buffer.concat([
    Buffer.from([0x00]),
    Buffer.from(mime + '\0', 'latin1'),
    Buffer.from([0x03, 0x00]),
    image
  ])
  const header = Buffer.alloc(10)
  header.write('APIC', 0, 'latin1')
  header.writeUInt32BE(body.length, 4) // ID3v2.3: ukuran frame bukan syncsafe
  return Buffer.concat([header, body])
}

// ---------- PNG ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

/** PNG RGB 8-bit berwarna gradasi sederhana (ukuran file kecil karena mudah dikompres). */
export function buildPng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // truecolor RGB
  const row = 1 + width * 3
  const raw = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    const shade = 0.6 + (0.4 * y) / height
    raw[y * row] = 0 // filter: none
    for (let x = 0; x < width; x++) {
      const o = y * row + 1 + x * 3
      raw[o] = Math.round(rgb[0] * shade)
      raw[o + 1] = Math.round(rgb[1] * shade)
      raw[o + 2] = Math.round(rgb[2] * shade)
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ])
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
  if (tags.picture) frames.push(apicFrame(tags.picture))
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

// ---------- FLAC ----------
//
// FLAC minimal yang valid: mono, 16-bit, 44.1 kHz, blok tetap 4096 sampel, setiap subframe bertipe
// CONSTANT (satu nilai sampel untuk seluruh blok). `level` = nilai sampel; 0 = hening.
// Nilai bukan nol (DC) berguna untuk menguji bahwa audio benar-benar mengalir ke Web Audio.

const FLAC_BLOCK = 4096
const FLAC_RATE = 44_100

function crc8(buf: Buffer): number {
  let crc = 0
  for (const b of buf) {
    crc ^= b
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff
  }
  return crc
}

function crc16(buf: Buffer): number {
  let crc = 0
  for (const b of buf) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}

/** Nomor frame dikodekan seperti UTF-8 (spesifikasi FLAC). */
function flacUtf8(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n])
  const bytes: number[] = []
  let v = n
  let limit = 0x3f // muatan bit yang muat di byte pertama, menyusut seiring bertambahnya byte lanjutan
  while (v > limit) {
    bytes.unshift(0x80 | (v & 0x3f))
    v >>>= 6
    limit >>= 1
  }
  const lead = (0xff << (7 - bytes.length)) & 0xff
  return Buffer.from([lead | v, ...bytes])
}

function flacFrame(index: number, level: number): Buffer {
  const header = Buffer.concat([
    Buffer.from([0xff, 0xf8, 0xc9, 0x08]), // sync, blok 4096, 44.1 kHz, mono, 16-bit
    flacUtf8(index)
  ])
  const sub = Buffer.alloc(3)
  sub[0] = 0x00 // subframe CONSTANT
  sub.writeInt16BE(level, 1)
  const body = Buffer.concat([header, Buffer.from([crc8(header)]), sub])
  const footer = Buffer.alloc(2)
  footer.writeUInt16BE(crc16(body))
  return Buffer.concat([body, footer])
}

function vorbisComment(tags: DummyTags): Buffer | null {
  const entries = [
    tags.title && `TITLE=${tags.title}`,
    tags.artist && `ARTIST=${tags.artist}`,
    tags.albumArtist && `ALBUMARTIST=${tags.albumArtist}`,
    tags.album && `ALBUM=${tags.album}`,
    tags.genre && `GENRE=${tags.genre}`,
    tags.track && `TRACKNUMBER=${tags.track}`,
    tags.year && `DATE=${tags.year}`
  ].filter((e): e is string => !!e)
  if (entries.length === 0) return null
  const parts: Buffer[] = []
  const str = (s: string): void => {
    const b = Buffer.from(s, 'utf8')
    const len = Buffer.alloc(4)
    len.writeUInt32LE(b.length)
    parts.push(len, b)
  }
  str('musicc-gen')
  const count = Buffer.alloc(4)
  count.writeUInt32LE(entries.length)
  parts.push(count)
  entries.forEach(str)
  return Buffer.concat(parts)
}

function metadataBlock(type: number, last: boolean, data: Buffer): Buffer {
  const h = Buffer.from([(last ? 0x80 : 0) | type, 0, 0, 0])
  h.writeUIntBE(data.length, 1, 3)
  return Buffer.concat([h, data])
}

export function buildFlac(tags: DummyTags, seconds = 1, level = 0): Buffer {
  const frames = Math.max(1, Math.ceil((seconds * FLAC_RATE) / FLAC_BLOCK))
  const total = BigInt(frames * FLAC_BLOCK)

  const info = Buffer.alloc(34)
  info.writeUInt16BE(FLAC_BLOCK, 0) // blok min
  info.writeUInt16BE(FLAC_BLOCK, 2) // blok maks
  // byte 4..9: ukuran frame min/maks = 0 (tidak diketahui)
  // 20 bit sample rate | 3 bit (channel-1) | 5 bit (bps-1) | 36 bit total sampel
  const packed = (BigInt(FLAC_RATE) << 44n) | (0n << 41n) | (15n << 36n) | total
  info.writeBigUInt64BE(packed, 10)
  // byte 18..33: MD5 = 0 (tidak diketahui)

  const comment = vorbisComment(tags)
  const blocks = comment
    ? [metadataBlock(0, false, info), metadataBlock(4, true, comment)]
    : [metadataBlock(0, true, info)]

  const audio = Array.from({ length: frames }, (_, i) => flacFrame(i, level))
  return Buffer.concat([Buffer.from('fLaC', 'latin1'), ...blocks, ...audio])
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
  albums: number
  coversEmbedded: number
  coversFolder: number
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
  const summary: GenerateSummary = {
    files: 0,
    tagged: 0,
    untagged: 0,
    corrupt: 0,
    duplicates: 0,
    albums: 0,
    coversEmbedded: 0,
    coversFolder: 0
  }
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

    // Cover bergiliran per album (tidak memakai rnd supaya isi pustaka lama tetap sama per seed).
    const coverMode = (['embedded', 'embedded', 'embedded', 'folder', 'none'] as const)[
      summary.albums % 5
    ]
    const hue = (summary.albums * 47) % 360
    const color: [number, number, number] = [
      Math.round(127 + 127 * Math.cos((hue * Math.PI) / 180)),
      Math.round(127 + 127 * Math.cos(((hue - 120) * Math.PI) / 180)),
      Math.round(127 + 127 * Math.cos(((hue + 120) * Math.PI) / 180))
    ]
    const picture = coverMode === 'none' ? undefined : buildPng(600, 600, color)
    if (coverMode === 'folder') writeFileSync(join(dir, 'cover.png'), picture!)
    summary.albums++
    if (coverMode === 'embedded') summary.coversEmbedded++
    if (coverMode === 'folder') summary.coversFolder++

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
            year,
            picture: coverMode === 'embedded' ? picture : undefined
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
