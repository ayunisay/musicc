import { describe, expect, it } from 'vitest'
import {
  clearUpcoming,
  currentItem,
  cycleRepeat,
  EMPTY_QUEUE,
  enqueue,
  jumpTo,
  move,
  next,
  parseQueueSnapshot,
  prev,
  remove,
  relabelSource,
  removeTracks,
  setQueue,
  setShuffle,
  syncWithSource,
  unlink,
  upcoming,
  type QueueState,
  type Rng
} from '../src/shared/queue'

function seeded(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ids = (s: QueueState): number[] => s.items.map((i) => i.trackId)
const cur = (s: QueueState): number | null => currentItem(s)?.trackId ?? null
const lib = { kind: 'library', label: 'Pustaka' } as const

/** Antrean 1..n, mulai di lagu ke-`start` (0-based). */
const q = (n: number, start = 0, base: Partial<QueueState> = {}): QueueState =>
  setQueue(
    { ...EMPTY_QUEUE, ...base },
    Array.from({ length: n }, (_, i) => i + 1),
    start,
    lib,
    seeded(1)
  ).state

describe('setQueue', () => {
  it('memutar dari indeks awal; antrean kosong → tidak memutar apa pun', () => {
    const r = setQueue(EMPTY_QUEUE, [10, 20, 30], 1, lib)
    expect(r.play?.trackId).toBe(20)
    expect(cur(r.state)).toBe(20)
    expect(r.state.source).toEqual(lib)
    expect(setQueue(EMPTY_QUEUE, [], 0, lib).play).toBeNull()
  })

  it('indeks di luar batas dijepit', () => {
    expect(setQueue(EMPTY_QUEUE, [1, 2], 99, lib).play?.trackId).toBe(2)
    expect(setQueue(EMPTY_QUEUE, [1, 2], -5, lib).play?.trackId).toBe(1)
  })

  it('lagu yang sama boleh muncul dua kali dengan uid berbeda', () => {
    const s = setQueue(EMPTY_QUEUE, [7, 7], 0, lib).state
    expect(s.items[0].uid).not.toBe(s.items[1].uid)
  })

  it('mode acak aktif → lagu pilihan diputar duluan, sisanya teracak, urutan asli disimpan', () => {
    const s = q(10, 4, { shuffle: true })
    expect(cur(s)).toBe(5)
    expect(s.index).toBe(0)
    expect([...ids(s)].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(ids(s)).not.toEqual([5, 1, 2, 3, 4, 6, 7, 8, 9, 10])
    expect(s.unshuffled).toHaveLength(10)
  })
})

describe('next', () => {
  it('maju satu per satu lalu berhenti di ujung (repeat off)', () => {
    let s = q(3)
    const r1 = next(s, true)
    expect(r1.play?.trackId).toBe(2)
    s = next(r1.state, true).state
    expect(cur(s)).toBe(3)
    const end = next(s, true)
    expect(end.play).toBeNull()
    expect(cur(end.state)).toBe(3)
  })

  it('repeat all → kembali ke awal', () => {
    const s = q(3, 2, { repeat: 'all' })
    expect(next(s, true).play?.trackId).toBe(1)
  })

  it('repeat one: otomatis mengulang lagu yang sama; tombol "berikutnya" tetap pindah lagu', () => {
    const s = q(3, 0, { repeat: 'one' })
    const auto = next(s, true)
    expect(auto).toMatchObject({ restart: true })
    expect(auto.play?.trackId).toBe(1)
    expect(next(s, false).play?.trackId).toBe(2)
  })

  it('repeat all + acak → putaran baru diacak ulang, lagu terakhir tidak langsung diulang', () => {
    let s = q(6, 0, { shuffle: true, repeat: 'all' })
    for (let k = 0; k < 5; k++) s = next(s, true, seeded(k)).state
    const last = cur(s)
    const r = next(s, true, seeded(99))
    expect(r.state.index).toBe(0)
    expect(r.play?.trackId).not.toBe(last)
    expect([...ids(r.state)].sort()).toEqual([1, 2, 3, 4, 5, 6].sort())
  })

  it('antrean kosong → null', () => {
    expect(next(EMPTY_QUEUE, true).play).toBeNull()
  })
})

describe('prev', () => {
  it('di atas 3 detik → ulang lagu aktif; di bawahnya → lagu sebelumnya', () => {
    const s = q(3, 1)
    expect(prev(s, 10)).toMatchObject({ restart: true })
    expect(prev(s, 10).play?.trackId).toBe(2)
    expect(prev(s, 1).play?.trackId).toBe(1)
  })

  it('di lagu pertama: repeat all → ke lagu terakhir; selain itu ulang dari awal', () => {
    expect(prev(q(3, 0, { repeat: 'all' }), 0).play?.trackId).toBe(3)
    expect(prev(q(3, 0), 0)).toMatchObject({ restart: true })
  })
})

describe('menyunting antrean', () => {
  it('enqueue next / end', () => {
    let s = q(3, 0)
    s = enqueue(s, [8, 9], 'next')
    expect(ids(s)).toEqual([1, 8, 9, 2, 3])
    s = enqueue(s, [7], 'end')
    expect(ids(s)).toEqual([1, 8, 9, 2, 3, 7])
    expect(cur(s)).toBe(1)
  })

  it('enqueue ke antrean kosong → belum ada lagu aktif, next memutar item pertama', () => {
    const s = enqueue(EMPTY_QUEUE, [5, 6], 'end')
    expect(cur(s)).toBeNull()
    expect(next(s, false).play?.trackId).toBe(5)
  })

  it('hapus item sebelum lagu aktif → lagu aktif tetap', () => {
    const s = q(4, 2)
    const r = remove(s, s.items[0].uid)
    expect(cur(r)).toBe(3)
    expect(ids(r)).toEqual([2, 3, 4])
  })

  it('hapus LAGU AKTIF → tetap selesai diputar (detached); next lanjut ke lagu sesudahnya', () => {
    const s = q(4, 1)
    const r = remove(s, s.items[1].uid)
    expect(r.detached).toBe(true)
    expect(cur(r)).toBeNull()
    expect(next(r, true).play?.trackId).toBe(3)
    expect(prev(r, 0).play?.trackId).toBe(1)
  })

  it('hapus lagu aktif yang merupakan item pertama → next memutar item yang menggantikannya', () => {
    const s = q(3, 0)
    const r = remove(s, s.items[0].uid)
    expect(r).toMatchObject({ index: -1, detached: true })
    expect(next(r, true).play?.trackId).toBe(2)
  })

  it('removeTracks menghapus semua kemunculan lagu', () => {
    const s = setQueue(EMPTY_QUEUE, [1, 2, 1, 3], 3, lib).state
    const r = removeTracks(s, new Set([1]))
    expect(ids(r)).toEqual([2, 3])
    expect(cur(r)).toBe(3)
  })

  it('move menjaga lagu aktif', () => {
    const s = q(4, 1) // aktif = 2
    const r = move(s, 3, 0)
    expect(ids(r)).toEqual([4, 1, 2, 3])
    expect(cur(r)).toBe(2)
    expect(move(s, 0, 9)).toBe(s) // di luar batas → tidak berubah
  })

  it('jumpTo dan clearUpcoming', () => {
    const s = q(4, 0)
    const j = jumpTo(s, s.items[2].uid)
    expect(j.play?.trackId).toBe(3)
    expect(ids(clearUpcoming(j.state))).toEqual([3])
    expect(jumpTo(s, 'tidak-ada').play).toBeNull()
  })
})

describe('mode acak & repeat', () => {
  it('acak hanya mengacak lagu berikutnya; dimatikan → urutan asli kembali, lagu aktif tetap', () => {
    const s = q(8, 2) // aktif = 3
    const on = setShuffle(s, true, seeded(5))
    expect(ids(on).slice(0, 3)).toEqual([1, 2, 3])
    expect(cur(on)).toBe(3)
    expect(ids(on).slice(3)).not.toEqual([4, 5, 6, 7, 8])

    const moved = next(on, false).state
    const off = setShuffle(moved, false)
    expect(ids(off)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(cur(off)).toBe(cur(moved))
  })

  it('lagu yang ditambahkan selama acak tetap ada setelah acak dimatikan', () => {
    let s = setShuffle(q(3, 0), true, seeded(2))
    s = enqueue(s, [9], 'next')
    s = enqueue(s, [10], 'end')
    const off = setShuffle(s, false)
    expect(ids(off)).toEqual([1, 9, 2, 3, 10])
  })

  it('cycleRepeat: off → all → one → off', () => {
    let s = EMPTY_QUEUE
    const seen: string[] = []
    for (let k = 0; k < 4; k++) {
      s = cycleRepeat(s)
      seen.push(s.repeat)
    }
    expect(seen).toEqual(['all', 'one', 'off', 'all'])
  })
})

describe('parseQueueSnapshot', () => {
  it('snapshot valid lolos apa adanya', () => {
    const state = setShuffle(q(5, 2, { repeat: 'all' }), true, seeded(3))
    const snap = { version: 1 as const, state, positionSec: 42.5 }
    expect(parseQueueSnapshot(JSON.parse(JSON.stringify(snap)))).toEqual(snap)
  })

  it.each([
    null,
    'x',
    { version: 2, state: EMPTY_QUEUE, positionSec: 0 },
    { version: 1, state: { ...EMPTY_QUEUE, items: [{ uid: 'a', trackId: 0 }] }, positionSec: 0 },
    {
      version: 1,
      state: {
        ...EMPTY_QUEUE,
        items: [
          { uid: 'a', trackId: 1 },
          { uid: 'a', trackId: 2 }
        ]
      },
      positionSec: 0
    },
    { version: 1, state: { ...EMPTY_QUEUE, repeat: 'kadang' }, positionSec: 0 },
    { version: 1, state: { ...EMPTY_QUEUE, index: -2 }, positionSec: 0 },
    { version: 1, state: { ...EMPTY_QUEUE, source: { kind: 'hack', label: 'x' } }, positionSec: 0 }
  ])('menolak bentuk tidak valid #%#', (v) => {
    expect(parseQueueSnapshot(v)).toBeNull()
  })

  it('indeks di luar batas dijepit; posisi negatif → 0', () => {
    const state = { ...q(2, 0), index: 10 }
    const r = parseQueueSnapshot({ version: 1, state, positionSec: -3 })
    expect(r?.state.index).toBe(1)
    expect(r?.positionSec).toBe(0)
  })
})

describe('syncWithSource (M2 2.3)', () => {
  const src = { kind: 'playlist' as const, id: 7, label: 'Kerja', live: true }
  /** Antrean playlist [1..n] mulai di indeks `start`. */
  const pq = (n: number, start: number, base: Partial<QueueState> = {}): QueueState =>
    setQueue(
      { ...EMPTY_QUEUE, ...base },
      Array.from({ length: n }, (_, i) => i + 1),
      start,
      src,
      seeded(1)
    ).state
  const uidOf = (s: QueueState, track: number): string | undefined =>
    s.items.find((i) => i.trackId === track)?.uid
  const order = (s: QueueState): number[] => {
    const byUid = new Map(s.items.map((i) => [i.uid, i.trackId]))
    return (s.unshuffled ?? []).map((u) => byUid.get(u)!)
  }

  it('tidak ada perubahan → antrean sama, uid tetap', () => {
    const s = pq(4, 1)
    const r = syncWithSource(s, [1, 2, 3, 4])
    expect(ids(r)).toEqual([1, 2, 3, 4])
    expect(r.items.map((i) => i.uid)).toEqual(s.items.map((i) => i.uid))
    expect(cur(r)).toBe(2)
  })

  it('lagu (bukan aktif) dihapus dari playlist → hilang dari antrean', () => {
    const r = syncWithSource(pq(5, 1), [1, 2, 3, 5])
    expect(ids(r)).toEqual([1, 2, 3, 5])
    expect(cur(r)).toBe(2)
    expect(next(r, false).play?.trackId).toBe(3)
  })

  it('lagu aktif dihapus → tetap selesai diputar (detached), lalu lanjut ke lagu sesudahnya', () => {
    const r = syncWithSource(pq(5, 2), [1, 2, 4, 5])
    expect(r.detached).toBe(true)
    expect(ids(r)).toEqual([1, 2, 4, 5])
    expect(next(r, true).play?.trackId).toBe(4)
    expect(prev(r, 0).play?.trackId).toBe(2)
  })

  it('lagu aktif dihapus bersama lagu sesudahnya → lanjut ke lagu berikutnya yang masih ada', () => {
    const r = syncWithSource(pq(5, 1), [1, 5]) // aktif 2 dihapus bersama 3 & 4
    expect(r.detached).toBe(true)
    expect(next(r, true).play?.trackId).toBe(5)
  })

  it('lagu aktif = lagu terakhir lalu dihapus → antrean selesai sesudahnya', () => {
    const r = syncWithSource(pq(3, 2), [1, 2])
    expect(r.detached).toBe(true)
    expect(next(r, true).play).toBeNull()
  })

  it('semua lagu dihapus → antrean kosong, lagu aktif tetap selesai', () => {
    const r = syncWithSource(pq(3, 1), [])
    expect(r.items).toEqual([])
    expect(r.detached).toBe(true)
    expect(next(r, true).play).toBeNull()
  })

  it('acak mati: lagu baru masuk di akhir (sesuai posisi playlist)', () => {
    const r = syncWithSource(pq(3, 0), [1, 2, 3, 9])
    expect(ids(r)).toEqual([1, 2, 3, 9])
    expect(cur(r)).toBe(1)
  })

  it('acak mati: urutan baru → lagu berikutnya mengikuti, lagu aktif tetap, tidak ada yang hilang', () => {
    const s = pq(5, 2) // aktif: 3
    const r = syncWithSource(s, [5, 1, 3, 2, 4])
    expect(ids(r)).toEqual([5, 1, 3, 2, 4])
    expect(cur(r)).toBe(3)
    expect(uidOf(r, 3)).toBe(uidOf(s, 3))
    expect(upcoming(r).map((i) => i.trackId)).toEqual([2, 4])
    // Lagu yang dipindah ke atas lagu aktif tetap diputar saat repeat-all berputar.
    expect(ids(r)).toContain(5)
  })

  it('antrean belum mulai (index -1) tetap belum mulai', () => {
    const s = { ...pq(3, 0), index: -1 }
    const r = syncWithSource(s, [3, 1, 2])
    expect(r.index).toBe(-1)
    expect(r.detached).toBe(false)
    expect(ids(r)).toEqual([3, 1, 2])
  })

  it('acak hidup: lagu baru disisipkan di antara lagu berikutnya, bukan di riwayat', () => {
    const s = next(pq(6, 0, { shuffle: true }), false).state // sudah putar 2 lagu
    const history = s.items.slice(0, s.index + 1).map((i) => i.uid)
    const r = syncWithSource(s, [1, 2, 3, 4, 5, 6, 20, 21], seeded(9))
    expect(r.items.slice(0, r.index + 1).map((i) => i.uid)).toEqual(history)
    expect(upcoming(r).map((i) => i.trackId)).toEqual(expect.arrayContaining([20, 21]))
    expect(r.items).toHaveLength(8)
    expect(order(r)).toEqual([1, 2, 3, 4, 5, 6, 20, 21])
  })

  it('acak hidup: urutan baru hanya mengubah urutan asli; acak dimatikan → ikut urutan baru', () => {
    const s = pq(5, 0, { shuffle: true })
    const r = syncWithSource(s, [5, 4, 3, 2, 1])
    expect(ids(r)).toEqual(ids(s))
    expect(order(r)).toEqual([5, 4, 3, 2, 1])
    expect(ids(setShuffle(r, false))).toEqual([5, 4, 3, 2, 1])
  })

  it('acak hidup: lagu dihapus → hilang dari antrean & urutan asli, lagu aktif tetap', () => {
    const s = pq(5, 0, { shuffle: true })
    const active = cur(s)!
    const drop = [1, 2, 3, 4, 5].find((t) => t !== active)!
    const desired = [1, 2, 3, 4, 5].filter((t) => t !== drop)
    const r = syncWithSource(s, desired)
    expect(ids(r)).not.toContain(drop)
    expect(cur(r)).toBe(active)
    expect(order(r)).toEqual(desired)
  })

  it('id dobel di input diabaikan', () => {
    expect(ids(syncWithSource(pq(2, 0), [1, 2, 2, 1]))).toEqual([1, 2])
  })

  it('relabelSource & unlink', () => {
    const s = pq(2, 0)
    expect(relabelSource(s, 'Santai').source).toEqual({ ...src, label: 'Santai' })
    expect(unlink(s).source).toEqual({ ...src, live: false })
    const l = unlink(s)
    expect(unlink(l)).toBe(l)
    expect(unlink(q(2)).source).toEqual(lib) // sumber tanpa tautan tidak diubah
  })

  it('snapshot menyimpan tanda live', () => {
    const snap = { version: 1 as const, state: pq(3, 1), positionSec: 0 }
    expect(parseQueueSnapshot(JSON.parse(JSON.stringify(snap)))?.state.source).toEqual(src)
    const bad = { ...snap, state: { ...snap.state, source: { ...src, live: 'ya' } } }
    expect(parseQueueSnapshot(bad)).toBeNull()
  })
})
