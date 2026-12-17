import { describe, expect, it } from 'vitest'
import { EntityResolver } from '../src/main/scanner/entities'
import { tidyExistingTitles } from '../src/main/services/tidyTitles'
import { insertTrack, memoryDb } from './helpers'

function setup(): {
  db: ReturnType<typeof memoryDb>
  add: (fileBase: string, title?: string, artist?: string | null) => number
  row: (id: number) => unknown
} {
  const db = memoryDb()
  db.prepare("INSERT INTO library_folders (path, added_at) VALUES ('C:/music', 0)").run()
  const add = (fileBase: string, title = fileBase, artist: string | null = null): number => {
    const artistId = new EntityResolver(db).artistId(artist)
    const id = insertTrack(db, 1, { title, artistId })
    db.prepare('UPDATE tracks SET file_name = ? WHERE id = ?').run(`${fileBase}.mp3`, id)
    return id
  }
  const row = (id: number): unknown =>
    db
      .prepare(
        'SELECT t.title, a.name AS artist FROM tracks t JOIN artists a ON a.id = t.artist_id WHERE t.id = ?'
      )
      .get(id)
  return { db, add, row }
}

describe('merapikan judul lagu yang sudah ada', () => {
  it('judul = nama file / judul video dirapikan; artis dikenali antarlagu; tag bersih tak disentuh', () => {
    const { db, add, row } = setup()
    const a = add('Band Song Lyrics 밴드 Song 가사 - Downloaded by x.com')
    const b = add('Band Other LIVE CLIP - Downloaded by x.com')
    const c = add('file', "Band 'Hit' Official MV | Uploader", 'Uploader')
    const d = add('rapi', 'Lagu Rapi', 'Penyanyi')

    expect(tidyExistingTitles(db).sort()).toEqual([a, b, c].sort())
    expect(row(a)).toEqual({ title: 'Song', artist: 'Band' })
    expect(row(b)).toEqual({ title: 'Other', artist: 'Band' })
    expect(row(c)).toEqual({ title: 'Hit', artist: 'Band' })
    expect(row(d)).toEqual({ title: 'Lagu Rapi', artist: 'Penyanyi' })
    // artis pengunggah yatim ikut dibersihkan
    expect(db.prepare("SELECT count(*) FROM artists WHERE name = 'Uploader'").pluck().get()).toBe(0)
  })

  it('hanya sekali per versi aturan', () => {
    const { db, add } = setup()
    add('Band - Song (Official Video)')
    expect(tidyExistingTitles(db)).toHaveLength(1)
    add('Band - Lain (Official Video)')
    expect(tidyExistingTitles(db)).toHaveLength(0)
  })
})

describe('judul yang sudah dipotong aturan versi lama', () => {
  it('ikut dirapikan ulang', () => {
    const { db, add, row } = setup()
    const id = add('Band Song Sub Lyrics 밴드 Song 가사 - Downloaded by x.com', 'Band Song Sub')
    expect(tidyExistingTitles(db)).toEqual([id])
    expect(row(id)).toEqual({ title: 'Song (Sub)', artist: 'Band' })
  })
})
