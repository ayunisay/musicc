import { describe, expect, it } from 'vitest'
import { guessFromFileName as g, tidyTrack } from '../src/main/scanner/filename'

describe('judul/artis dari nama file', () => {
  it('rip video lirik: Latin · Hangul · Latin + keterangan + pengunggah', () => {
    expect(
      g(
        'Xdinary Heroes 엑스디너리 히어로즈 FEELING NICE Lyrics Color Coded Han_Rom_Eng ShadowByYoongi'
      )
    ).toEqual({ artist: 'Xdinary Heroes', title: 'FEELING NICE' })
  })

  it('judul dalam kutip + M/V', () => {
    expect(g(`TWICE "FANCY" M/V`)).toEqual({ artist: 'TWICE', title: 'FANCY' })
    expect(g(`Xdinary Heroes(엑스디너리 히어로즈) 'Test Song' Official MV`)).toEqual({
      artist: 'Xdinary Heroes',
      title: 'Test Song'
    })
    expect(g('アーティスト「曲名」')).toEqual({ artist: 'アーティスト', title: '曲名' })
  })

  it('pemisah " - " dan keterangan dalam kurung', () => {
    expect(g('Band Name - Song Title (Official Music Video)')).toEqual({
      artist: 'Band Name',
      title: 'Song Title'
    })
    expect(g('Band Name - Song Title [Lyrics] [HD]')).toEqual({
      artist: 'Band Name',
      title: 'Song Title'
    })
    expect(g('artist_-_song_title')).toEqual({ artist: 'artist', title: 'song title' })
  })

  it('nomor trek di depan dibuang', () => {
    expect(g('01 - Song Title')).toEqual({ artist: null, title: 'Song Title' })
    expect(g('03. Band - Song')).toEqual({ artist: 'Band', title: 'Song' })
  })

  it('kurung yang bukan sampah dipertahankan', () => {
    expect(g('Band - Song (feat. Someone)')).toEqual({
      artist: 'Band',
      title: 'Song (feat. Someone)'
    })
    expect(g('Song (Acoustic Version)')).toEqual({ artist: null, title: 'Song (Acoustic Version)' })
  })

  it('nama biasa tanpa pola → apa adanya', () => {
    expect(g('Rekaman Latihan')).toEqual({ artist: null, title: 'Rekaman Latihan' })
    expect(g('1999')).toEqual({ artist: null, title: '1999' })
  })

  it('tidak pernah kosong', () => {
    expect(g('Official Video')).toEqual({ artist: null, title: 'Official Video' })
    expect(g('[MV]')).toEqual({ artist: null, title: '[MV]' })
  })
})

describe('pola dari pengunduh YouTube', () => {
  it('judul diulang setelah nama Korea + "가사" + "Downloaded by"', () => {
    expect(
      g(
        'Xdinary Heroes more than i like Lyrics 엑스디너리 히어로즈 more than i like 가사 Color Coded Han_Rom_Eng - Downloaded by theYouTubeTool.com'
      )
    ).toEqual({ artist: 'Xdinary Heroes', title: 'more than i like' })
    expect(
      g(
        'Xdinary Heroes Diamond Lyrics 엑스디너리 히어로즈 Diamond 가사 Color Coded_Eng  ShadowByYoongi - Downloaded by theYouTubeTool.com'
      )
    ).toEqual({ artist: 'Xdinary Heroes', title: 'Diamond' })
  })

  it('tanpa pemisah: pakai artis yang sudah dikenal', () => {
    const name = 'Xdinary Heroes No Matter LIVE CLIP - Downloaded by theYouTubeTool.com'
    expect(g(name)).toEqual({ artist: null, title: 'Xdinary Heroes No Matter' })
    expect(g(name, ['Xdinary Heroes'])).toEqual({ artist: 'Xdinary Heroes', title: 'No Matter' })
  })
})

describe('tidyTrack: kapan tag dipakai', () => {
  it('tag judul bersih → tag dipakai apa adanya', () => {
    expect(tidyTrack({ title: 'Song', artist: 'Band' }, 'whatever Lyrics')).toEqual({
      title: 'Song',
      artist: 'Band'
    })
  })

  it('tag judul = judul video → dirapikan; artis tebakan menggantikan nama pengunggah', () => {
    expect(
      tidyTrack(
        {
          title:
            "Xdinary Heroes (엑스디너리 히어로즈) 'FEELING NICE' Lyrics [Color Coded Han_Rom_Eng] | ShadowByYoongi",
          artist: 'ShadowByYoongi'
        },
        'file'
      )
    ).toEqual({ title: 'FEELING NICE', artist: 'Xdinary Heroes' })
  })

  it('tanpa tag judul → dari nama file; tag artis yang ada tetap dipakai', () => {
    expect(tidyTrack({ title: null, artist: 'Asli' }, 'Lain - Judul')).toEqual({
      title: 'Judul',
      artist: 'Asli'
    })
  })
})

describe('hanya awal judul yang diulang', () => {
  it('sisa judul jadi keterangan dalam kurung', () => {
    expect(
      g(
        'Xdinary Heroes FiRE My Sweet Misery Lyrics 엑스디너리 히어로즈 FiRE 가사 Color Coded_Eng - Downloaded by theYouTubeTool.com'
      )
    ).toEqual({ artist: 'Xdinary Heroes', title: 'FiRE (My Sweet Misery)' })
  })
})
