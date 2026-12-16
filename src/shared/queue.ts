/**
 * Logika antrean (tahap 0.6) — fungsi murni, tanpa I/O. Setiap operasi mengembalikan state baru.
 *
 * Model:
 * - `items` = antrean dalam URUTAN PUTAR (yang tampil ke pengguna). Tiap item punya `uid` sendiri,
 *   jadi lagu yang sama boleh muncul dua kali.
 * - `index` = posisi lagu aktif di `items`; -1 = belum ada.
 * - `detached` = lagu yang sedang diputar sudah dihapus dari antrean. Lagu itu tetap selesai
 *   diputar; `index` lalu menunjuk item SEBELUM celah, jadi `next` lanjut ke item sesudahnya.
 * - Acak: hanya lagu BERIKUTNYA yang diacak (riwayat & lagu aktif tetap). Urutan asli disimpan
 *   di `unshuffled` supaya bisa dikembalikan saat acak dimatikan.
 */

export type RepeatMode = 'off' | 'all' | 'one'

export interface QueueItem {
  uid: string
  trackId: number
}

export type QueueSourceKind = 'library' | 'album' | 'artist' | 'playlist' | 'search'

export interface QueueSource {
  kind: QueueSourceKind
  id?: number
  label: string
}

export interface QueueState {
  items: QueueItem[]
  index: number
  detached: boolean
  shuffle: boolean
  unshuffled: string[] | null
  repeat: RepeatMode
  source: QueueSource | null
}

export const EMPTY_QUEUE: QueueState = {
  items: [],
  index: -1,
  detached: false,
  shuffle: false,
  unshuffled: null,
  repeat: 'off',
  source: null
}

/** Batas wajar supaya snapshot yang disimpan tidak membengkak. */
export const MAX_QUEUE_ITEMS = 20_000

/** Ambang `prev`: lebih dari ini → ulang lagu aktif dari awal, bukan mundur. */
export const PREV_RESTART_THRESHOLD_S = 3

export type Rng = () => number

let uidSeq = 0
export function newUid(): string {
  uidSeq = (uidSeq + 1) % 1_000_000
  return `${Math.random().toString(36).slice(2, 10)}${uidSeq.toString(36)}`
}

const makeItems = (trackIds: readonly number[]): QueueItem[] =>
  trackIds.map((trackId) => ({ uid: newUid(), trackId }))

export function shuffled<T>(arr: readonly T[], rng: Rng): T[] {
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function currentItem(s: QueueState): QueueItem | null {
  if (s.detached || s.index < 0) return null
  return s.items[s.index] ?? null
}

/** Item yang akan diputar sesudah lagu aktif (untuk pratinjau "berikutnya"). */
export function upcoming(s: QueueState): QueueItem[] {
  return s.items.slice(s.index + 1)
}

/** Hasil navigasi: state baru + item yang harus diputar (null = berhenti). */
export interface Step {
  state: QueueState
  play: QueueItem | null
  /** true = putar ulang lagu yang sama dari awal (bukan memuat lagu lain). */
  restart: boolean
}

const step = (state: QueueState, play: QueueItem | null, restart = false): Step => ({
  state,
  play,
  restart
})

// ---------------------------------------------------------------- mengganti antrean

/** Ganti seluruh antrean (mis. "putar album ini mulai lagu ke-3"). Mode acak/repeat dipertahankan. */
export function setQueue(
  s: QueueState,
  trackIds: readonly number[],
  startIndex: number,
  source: QueueSource | null,
  rng: Rng = Math.random
): Step {
  const ids = trackIds.slice(0, MAX_QUEUE_ITEMS)
  if (ids.length === 0) return step({ ...EMPTY_QUEUE, shuffle: s.shuffle, repeat: s.repeat }, null)

  const start = Math.min(Math.max(0, Math.trunc(startIndex)), ids.length - 1)
  let items = makeItems(ids)
  let index = start
  let unshuffled: string[] | null = null

  if (s.shuffle) {
    unshuffled = items.map((i) => i.uid)
    const first = items[start]
    items = [
      first,
      ...shuffled(
        items.filter((_, i) => i !== start),
        rng
      )
    ]
    index = 0
  }

  const state: QueueState = { ...s, items, index, detached: false, unshuffled, source }
  return step(state, items[index])
}

// ---------------------------------------------------------------- navigasi

/**
 * Maju. `auto` = dipanggil karena lagu selesai (repeat 'one' mengulang lagu yang sama);
 * tombol "berikutnya" memakai auto = false (selalu pindah lagu).
 */
export function next(s: QueueState, auto: boolean, rng: Rng = Math.random): Step {
  if (s.items.length === 0) return step(s, null)

  const cur = currentItem(s)
  if (auto && s.repeat === 'one' && cur) return step(s, cur, true)

  const n = s.index + 1
  if (n < s.items.length) {
    const state = { ...s, index: n, detached: false }
    return step(state, state.items[n])
  }

  // Sudah di ujung antrean.
  if (s.repeat === 'off') return step(s, null)

  let items = s.items
  if (s.shuffle && items.length > 1) {
    // Putaran baru diacak ulang; hindari lagu yang baru saja selesai muncul lagi duluan.
    const last = cur ?? items[items.length - 1]
    const rest = shuffled(
      items.filter((i) => i.uid !== last.uid),
      rng
    )
    const pos = 1 + Math.floor(rng() * rest.length)
    items = [...rest.slice(0, pos), last, ...rest.slice(pos)]
  }
  const state = { ...s, items, index: 0, detached: false }
  return step(state, items[0])
}

/** Mundur. Bila lagu aktif sudah diputar > 3 detik, ulang dari awal (perilaku pemutar umum). */
export function prev(s: QueueState, positionSec: number): Step {
  if (s.items.length === 0) return step(s, null)
  const cur = currentItem(s)

  if (cur && positionSec > PREV_RESTART_THRESHOLD_S) return step(s, cur, true)

  if (s.detached) {
    // index menunjuk item sebelum celah: itulah "sebelumnya".
    const i = Math.max(0, s.index)
    const state = { ...s, index: i, detached: false }
    return step(state, state.items[i])
  }

  const p = s.index - 1
  if (p >= 0) {
    const state = { ...s, index: p }
    return step(state, state.items[p])
  }
  if (s.repeat === 'all') {
    const last = s.items.length - 1
    const state = { ...s, index: last }
    return step(state, state.items[last])
  }
  return cur ? step(s, cur, true) : step(s, null)
}

/** Lompat ke item tertentu (mis. klik di daftar antrean). */
export function jumpTo(s: QueueState, uid: string): Step {
  const i = s.items.findIndex((it) => it.uid === uid)
  if (i < 0) return step(s, null)
  const state = { ...s, index: i, detached: false }
  return step(state, state.items[i])
}

// ---------------------------------------------------------------- menyunting antrean

/** Tambah lagu: 'next' = sesudah lagu aktif, 'end' = di akhir antrean. */
export function enqueue(
  s: QueueState,
  trackIds: readonly number[],
  where: 'next' | 'end'
): QueueState {
  const room = MAX_QUEUE_ITEMS - s.items.length
  const added = makeItems(trackIds.slice(0, Math.max(0, room)))
  if (added.length === 0) return s

  const at = where === 'next' ? s.index + 1 : s.items.length
  const items = [...s.items.slice(0, at), ...added, ...s.items.slice(at)]

  let unshuffled = s.unshuffled
  if (s.shuffle && unshuffled) {
    const addedUids = added.map((a) => a.uid)
    const anchor = s.index >= 0 ? s.items[s.index]?.uid : undefined
    const anchorPos = anchor ? unshuffled.indexOf(anchor) : -1
    unshuffled =
      where === 'next' && anchorPos >= 0
        ? [...unshuffled.slice(0, anchorPos + 1), ...addedUids, ...unshuffled.slice(anchorPos + 1)]
        : [...unshuffled, ...addedUids]
  }
  return { ...s, items, unshuffled }
}

/** Hapus satu item. Menghapus lagu aktif tidak menghentikannya (lihat `detached`). */
export function remove(s: QueueState, uid: string): QueueState {
  const i = s.items.findIndex((it) => it.uid === uid)
  if (i < 0) return s

  const items = s.items.filter((_, k) => k !== i)
  const unshuffled = s.unshuffled?.filter((u) => u !== uid) ?? null
  if (items.length === 0) {
    return { ...s, items, index: -1, detached: s.index === i && !s.detached, unshuffled }
  }

  let { index, detached } = s
  if (i < index || (detached && i === index)) {
    index--
  } else if (i === index) {
    detached = true
    index--
  }
  return { ...s, items, index, detached, unshuffled }
}

/** Hapus semua item untuk lagu-lagu tertentu (mis. folder pustakanya dihapus). */
export function removeTracks(s: QueueState, trackIds: ReadonlySet<number>): QueueState {
  let out = s
  for (const it of s.items) if (trackIds.has(it.trackId)) out = remove(out, it.uid)
  return out
}

/** Pindahkan item (drag-and-drop di daftar antrean). Lagu aktif tetap aktif. */
export function move(s: QueueState, from: number, to: number): QueueState {
  const n = s.items.length
  if (from < 0 || from >= n || to < 0 || to >= n || from === to) return s
  const anchor = s.index >= 0 ? s.items[s.index].uid : null
  const items = s.items.slice()
  const [it] = items.splice(from, 1)
  items.splice(to, 0, it)
  const index = anchor ? items.findIndex((x) => x.uid === anchor) : s.index
  return { ...s, items, index }
}

/** Hapus semua item kecuali lagu aktif. */
export function clearUpcoming(s: QueueState): QueueState {
  const cur = currentItem(s)
  if (!cur) return { ...EMPTY_QUEUE, shuffle: s.shuffle, repeat: s.repeat }
  return { ...s, items: [cur], index: 0, unshuffled: s.shuffle ? [cur.uid] : null }
}

// ---------------------------------------------------------------- mode

export function setShuffle(s: QueueState, on: boolean, rng: Rng = Math.random): QueueState {
  if (on === s.shuffle) return s

  if (on) {
    const head = s.items.slice(0, s.index + 1)
    const tail = shuffled(s.items.slice(s.index + 1), rng)
    return { ...s, shuffle: true, unshuffled: s.items.map((i) => i.uid), items: [...head, ...tail] }
  }

  // Kembalikan urutan asli; item yang ditambahkan selama acak diletakkan di akhir.
  const byUid = new Map(s.items.map((i) => [i.uid, i]))
  const restored = (s.unshuffled ?? []).flatMap((u) => byUid.get(u) ?? [])
  const seen = new Set(restored.map((i) => i.uid))
  const items = [...restored, ...s.items.filter((i) => !seen.has(i.uid))]
  const anchor = s.index >= 0 ? s.items[s.index]?.uid : undefined
  const index = anchor ? items.findIndex((i) => i.uid === anchor) : -1
  return { ...s, shuffle: false, unshuffled: null, items, index }
}

export function cycleRepeat(s: QueueState): QueueState {
  const order: RepeatMode[] = ['off', 'all', 'one']
  return { ...s, repeat: order[(order.indexOf(s.repeat) + 1) % order.length] }
}

// ---------------------------------------------------------------- persistensi

export interface QueueSnapshot {
  version: 1
  state: QueueState
  /** Posisi (detik) lagu aktif saat disimpan, untuk dilanjutkan setelah app dibuka ulang. */
  positionSec: number
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const SOURCE_KINDS: readonly string[] = ['library', 'album', 'artist', 'playlist', 'search']

/**
 * Memvalidasi snapshot dari penyimpanan / IPC. Mengembalikan null bila bentuknya tidak valid.
 * Dipakai di main (sebelum disimpan) dan renderer (saat dimuat).
 */
export function parseQueueSnapshot(v: unknown): QueueSnapshot | null {
  if (!isObj(v) || v.version !== 1 || !isObj(v.state)) return null
  const st = v.state
  if (!Array.isArray(st.items) || st.items.length > MAX_QUEUE_ITEMS) return null

  const items: QueueItem[] = []
  const uids = new Set<string>()
  for (const it of st.items) {
    if (!isObj(it) || typeof it.uid !== 'string' || it.uid.length === 0 || it.uid.length > 64)
      return null
    if (!Number.isSafeInteger(it.trackId) || (it.trackId as number) < 1) return null
    if (uids.has(it.uid)) return null
    uids.add(it.uid)
    items.push({ uid: it.uid, trackId: it.trackId as number })
  }

  if (!Number.isInteger(st.index) || (st.index as number) < -1) return null
  const index = Math.min(st.index as number, items.length - 1)
  if (typeof st.detached !== 'boolean' || typeof st.shuffle !== 'boolean') return null
  if (st.repeat !== 'off' && st.repeat !== 'all' && st.repeat !== 'one') return null

  let unshuffled: string[] | null = null
  if (st.unshuffled !== null) {
    if (!Array.isArray(st.unshuffled) || !st.unshuffled.every((u) => typeof u === 'string'))
      return null
    unshuffled = (st.unshuffled as string[]).filter((u) => uids.has(u))
  }

  let source: QueueSource | null = null
  if (st.source !== null) {
    const src = st.source
    if (!isObj(src) || !SOURCE_KINDS.includes(src.kind as string) || typeof src.label !== 'string')
      return null
    if (src.id !== undefined && !Number.isSafeInteger(src.id)) return null
    source = {
      kind: src.kind as QueueSourceKind,
      label: src.label.slice(0, 200),
      ...(src.id !== undefined ? { id: src.id as number } : {})
    }
  }

  const positionSec =
    typeof v.positionSec === 'number' && Number.isFinite(v.positionSec) && v.positionSec > 0
      ? v.positionSec
      : 0

  return {
    version: 1,
    positionSec,
    state: {
      items,
      index,
      detached: st.detached && index < items.length,
      shuffle: st.shuffle,
      unshuffled: st.shuffle ? unshuffled : null,
      repeat: st.repeat,
      source
    }
  }
}
