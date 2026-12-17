import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { AppError } from '../src/main/errors'
import { getLyrics } from '../src/main/services/lyrics'
import { activeLine, parseLyrics } from '../src/shared/lrc'
import { romanizeHangul, romanizeKana, romanizeLine } from '../src/shared/romanize'
import { insertTrack, memoryDb } from './helpers'

// Teks contoh buatan sendiri (kata umum), bukan lirik lagu.

describe('parse LRC', () => {
  it('cap waktu ganda, tag metadata diabaikan, offset diterapkan, urut waktu', () => {
    const r = parseLyrics('\uFEFF[ar:Contoh]\n[00:03.00][00:05.00]dua\n[00:01.5]satu\n[offset:500]')
    expect(r.synced).toBe(true)
    expect(r.lines).toEqual([
      { timeMs: 1000, text: 'satu' },
      { timeMs: 2500, text: 'dua' },
      { timeMs: 4500, text: 'dua' }
    ])
  })

  it('tanpa cap waktu → teks biasa, baris kosong di tepi dibuang', () => {
    expect(parseLyrics('\r\n\nbaris satu\r\n\nbaris dua\n\n')).toEqual({
      synced: false,
      lines: [
        { timeMs: null, text: 'baris satu' },
        { timeMs: null, text: '' },
        { timeMs: null, text: 'baris dua' }
      ]
    })
  })

  it('baris aktif', () => {
    const lines = [1000, 2500, 4500].map((timeMs) => ({ timeMs, text: 'x' }))
    expect([0, 1000, 3000, 99_999].map((ms) => activeLine(lines, ms))).toEqual([-1, 0, 1, 2])
  })
})

describe('romanisasi', () => {
  it('Hangul: per suku kata + konsonan akhir pindah ke depan vokal + ㄹㄹ', () => {
    expect(romanizeHangul('안녕하세요')).toBe('annyeonghaseyo')
    expect(romanizeHangul('한국어')).toBe('hangugeo')
    expect(romanizeHangul('음악')).toBe('eumak')
    expect(romanizeHangul('서울')).toBe('seoul')
    expect(romanizeHangul('빨리')).toBe('ppalli')
  })

  it('kana → Hepburn: yōon, っ, ー, katakana + vokal kecil', () => {
    expect(romanizeKana('さくら')).toBe('sakura')
    expect(romanizeKana('がっこう')).toBe('gakkou')
    expect(romanizeKana('しゃしん')).toBe('shashin')
    expect(romanizeKana('マッチ')).toBe('matchi')
    expect(romanizeKana('コーヒー')).toBe('koohii')
    expect(romanizeKana('ファン')).toBe('fan')
  })

  it('per baris: campuran tetap, kanji dibiarkan, Latin/kanji saja → null', () => {
    expect(romanizeLine('오늘 hello 음악')).toBe('oneul hello eumak')
    expect(romanizeLine('東京タワー')).toBe('東京tawaa')
    expect(romanizeLine('hello')).toBeNull()
    expect(romanizeLine('漢字')).toBeNull()
  })
})

describe('mencari lirik lagu', () => {
  const setup = (): { db: ReturnType<typeof memoryDb>; id: number; stem: string } => {
    const db = memoryDb()
    db.prepare("INSERT INTO library_folders (path, added_at) VALUES ('C:/music', 0)").run()
    const dir = mkdtempSync(join(tmpdir(), 'musicc-lyrics-'))
    const id = insertTrack(db, 1)
    const stem = join(dir, 'Lagu')
    db.prepare('UPDATE tracks SET path = ? WHERE id = ?').run(`${stem}.mp3`, id)
    return { db, id, stem }
  }
  const none = async (): Promise<null> => null

  it('.lrc di samping lagu lebih dulu dari .txt dan tag', async () => {
    const { db, id, stem } = setup()
    writeFileSync(`${stem}.txt`, 'teks')
    writeFileSync(`${stem}.lrc`, '[00:01.00]baris')
    const r = await getLyrics(db, { trackId: id }, async () => 'tertanam')
    expect(r).toEqual({ source: 'lrc', synced: true, lines: [{ timeMs: 1000, text: 'baris' }] })
  })

  it('.txt, lalu lirik tertanam, lalu null', async () => {
    const { db, id, stem } = setup()
    expect(await getLyrics(db, { trackId: id }, none)).toBeNull()
    expect((await getLyrics(db, { trackId: id }, async () => 'tertanam'))?.source).toBe('embedded')
    writeFileSync(`${stem}.txt`, 'teks')
    expect((await getLyrics(db, { trackId: id }, none))?.source).toBe('txt')
  })

  it('lagu tidak ada / input salah → AppError', async () => {
    const { db } = setup()
    await expect(getLyrics(db, { trackId: 999 }, none)).rejects.toThrow(AppError)
    await expect(getLyrics(db, { trackId: 'x' }, none)).rejects.toThrow(AppError)
  })
})
