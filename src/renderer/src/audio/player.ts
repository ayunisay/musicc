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
  relabelSource,
  remove,
  removeTracks,
  setQueue,
  setShuffle,
  syncWithSource,
  unlink,
  type QueueSource,
  type QueueState,
  type Step
} from '../../../shared/queue'
import type { TrackRow } from '../../../shared/types'
import { engine, type AudioEngine } from './engine'

/**
 * Pengendali pemutaran (tahap 0.6): menghubungkan logika antrean murni (`shared/queue.ts`)
 * dengan audio engine, dan menyimpan antrean ke DB lewat IPC.
 *
 * - Lagu selesai → otomatis lanjut (mengikuti repeat/acak).
 * - Lagu gagal diputar (file hilang/rusak) → dilewati, maksimal sepanjang antrean (tidak loop).
 * - Antrean + posisi disimpan (debounce) dan dipulihkan saat app dibuka, dalam keadaan jeda.
 * - Antrean dari playlist tetap tertaut (`source.live`): playlist diedit → antrean menyesuaikan
 *   (M2 2.3). Menyunting antrean sendiri memutus tautan itu.
 */

export interface PlayerSnapshot {
  queue: QueueState
  current: TrackRow | null
  /** Info lagu per id untuk menampilkan antrean (diisi bertahap lewat tracks:getMany). */
  tracks: ReadonlyMap<number, TrackRow>
  restored: boolean
}

const SAVE_DEBOUNCE_MS = 500
const POSITION_SAVE_EVERY_MS = 5000

export class Player {
  private readonly engine: AudioEngine
  private snap: PlayerSnapshot = {
    queue: EMPTY_QUEUE,
    current: null,
    tracks: new Map(),
    restored: false
  }
  private readonly listeners = new Set<() => void>()
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private lastPositionSave = 0
  private skipBudget = 0
  private syncSeq = 0

  constructor(e: AudioEngine) {
    this.engine = e
    e.onEnded(() => this.apply(next(this.snap.queue, true)))

    let lastState = e.getSnapshot().state
    e.subscribe(() => {
      const s = e.getSnapshot()
      if (s.state !== lastState) {
        if (s.state === 'playing') this.skipBudget = this.snap.queue.items.length
        if (s.state === 'error') this.skipBroken()
        if (s.state === 'paused') this.scheduleSave(0)
        lastState = s.state
      }
      if (s.state === 'playing' && Date.now() - this.lastPositionSave > POSITION_SAVE_EVERY_MS) {
        this.scheduleSave(0)
      }
    })

    window.api.on('library:changed', (c) => {
      if (c.removed.length > 0)
        this.setQueueState(removeTracks(this.snap.queue, new Set(c.removed)))
      void this.refreshTracks([...c.updated, ...c.missing])
    })
    window.api.on('playlist:changed', ({ playlistId, deleted }) => {
      void this.syncPlaylist(playlistId, deleted === true)
    })
    window.api.on('favorites:changed', () => void this.syncLiked())
    // Cover baru selesai dibuat → perbarui coverKey lagu aktif (bar Now Playing, Media Session).
    window.api.on('library:coversChanged', (c) => {
      const cur = this.snap.current
      if (cur?.albumId != null && c.albumIds.includes(cur.albumId))
        void this.refreshTracks([cur.id])
    })
  }

  // ---------- state untuk React ----------

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getSnapshot = (): PlayerSnapshot => this.snap

  private emit(patch: Partial<PlayerSnapshot>): void {
    this.snap = { ...this.snap, ...patch }
    this.listeners.forEach((l) => l())
  }

  private setQueueState(queue: QueueState): void {
    const cur = currentItem(queue)
    this.emit({
      queue,
      current: cur ? (this.snap.tracks.get(cur.trackId) ?? this.snap.current) : this.snap.current
    })
    this.scheduleSave()
    void this.ensureTracks(queue)
  }

  /** Antrean masih tertaut ke playlist ini? */
  private linkedTo(playlistId: number): boolean {
    const src = this.snap.queue.source
    return src?.kind === 'playlist' && src.id === playlistId && src.live === true
  }

  /** Playlist yang sedang diputar berubah → sesuaikan antrean tanpa mengganggu lagu aktif. */
  private async syncPlaylist(playlistId: number, deleted: boolean): Promise<void> {
    if (!this.linkedTo(playlistId)) return
    if (deleted) return this.setQueueState(unlink(this.snap.queue))
    const seq = ++this.syncSeq
    const [ids, lists] = await Promise.all([
      window.api.invoke('playlist:ids', { playlistId }),
      window.api.invoke('playlist:list')
    ])
    // Abaikan hasil yang sudah usang (ada perubahan lebih baru, atau antrean sudah diganti).
    if (seq !== this.syncSeq || !this.linkedTo(playlistId)) return
    if (!ids.ok) return console.error('[player] playlist:ids', ids.error.message)
    let queue = syncWithSource(this.snap.queue, ids.data)
    const name = lists.ok ? lists.data.find((p) => p.id === playlistId)?.name : undefined
    if (name !== undefined) queue = relabelSource(queue, name)
    this.setQueueState(queue)
  }

  /** Sedang memutar "Disukai" dan masih tertaut → ikuti perubahan favorit. */
  private async syncLiked(): Promise<void> {
    const live = (): boolean => {
      const src = this.snap.queue.source
      return src?.kind === 'liked' && src.live === true
    }
    if (!live()) return
    const seq = ++this.syncSeq
    const ids = await window.api.invoke('favorites:ids', { playableOnly: true })
    if (seq !== this.syncSeq || !live()) return
    if (!ids.ok) return console.error('[player] favorites:ids', ids.error.message)
    this.setQueueState(syncWithSource(this.snap.queue, ids.data))
  }

  // ---------- perintah ----------

  /** Ganti antrean dan mulai memutar `trackIds[startIndex]`. */
  playTracks(tracks: TrackRow[], startIndex: number, source: QueueSource): void {
    this.remember(tracks)
    this.skipBudget = tracks.length
    this.apply(
      setQueue(
        this.snap.queue,
        tracks.map((t) => t.id),
        startIndex,
        source
      )
    )
  }

  /**
   * Seperti playTracks, tapi dengan id saja (mis. "putar semua" dari tabel 10.000 lagu).
   * Info lagu diambil bertahap; `known` (lagu yang diklik) dipakai supaya judul langsung tampil.
   */
  playIds(ids: number[], startIndex: number, source: QueueSource, known: TrackRow[] = []): void {
    this.remember(known)
    this.skipBudget = ids.length
    this.apply(setQueue(this.snap.queue, ids, startIndex, source))
  }

  /** Putar daftar lagu dalam urutan acak (mode acak dinyalakan), mulai dari lagu acak. */
  playShuffled(tracks: TrackRow[], source: QueueSource): void {
    if (tracks.length === 0) return
    this.remember(tracks)
    this.skipBudget = tracks.length
    const start = Math.floor(Math.random() * tracks.length)
    this.apply(
      setQueue(
        { ...this.snap.queue, shuffle: true },
        tracks.map((t) => t.id),
        start,
        source
      )
    )
  }

  next(): void {
    this.apply(next(this.snap.queue, false))
  }

  prev(): void {
    this.apply(prev(this.snap.queue, this.engine.getSnapshot().currentTime))
  }

  jumpTo(uid: string): void {
    this.apply(jumpTo(this.snap.queue, uid))
  }

  enqueue(tracks: TrackRow[], where: 'next' | 'end'): void {
    this.remember(tracks)
    this.setQueueState(
      enqueue(
        unlink(this.snap.queue),
        tracks.map((t) => t.id),
        where
      )
    )
  }

  remove(uid: string): void {
    this.setQueueState(remove(unlink(this.snap.queue), uid))
  }

  move(from: number, to: number): void {
    this.setQueueState(move(unlink(this.snap.queue), from, to))
  }

  clearUpcoming(): void {
    this.setQueueState(clearUpcoming(unlink(this.snap.queue)))
  }

  toggleShuffle(): void {
    this.setQueueState(setShuffle(this.snap.queue, !this.snap.queue.shuffle))
  }

  cycleRepeat(): void {
    this.setQueueState(cycleRepeat(this.snap.queue))
  }

  /** Terapkan hasil navigasi: perbarui antrean, lalu putar/ulang/hentikan sesuai hasilnya. */
  private apply(r: Step): void {
    this.setQueueState(r.state)
    if (!r.play) {
      if (this.engine.getSnapshot().state === 'ended') this.emit({}) // antrean habis
      return
    }
    const track = this.snap.tracks.get(r.play.trackId) ?? null
    this.emit({ current: track })
    if (r.restart && this.engine.getSnapshot().trackId === r.play.trackId) {
      void this.engine.restart()
    } else {
      void this.engine.load(r.play.trackId)
    }
  }

  /** Lagu aktif gagal diputar → lewati ke berikutnya (dibatasi supaya tidak berputar tanpa henti). */
  private skipBroken(): void {
    if (this.skipBudget <= 0) return
    this.skipBudget--
    const r = next(this.snap.queue, false)
    // Repeat 'all' bisa kembali ke lagu rusak yang sama; budget yang menghentikannya.
    if (r.play) this.apply(r)
  }

  // ---------- info lagu ----------

  private remember(tracks: TrackRow[]): void {
    if (tracks.length === 0) return
    const map = new Map(this.snap.tracks)
    for (const t of tracks) map.set(t.id, t)
    this.emit({ tracks: map })
  }

  private async ensureTracks(queue: QueueState): Promise<void> {
    const missing = [...new Set(queue.items.map((i) => i.trackId))].filter(
      (id) => !this.snap.tracks.has(id)
    )
    await this.refreshTracks(missing)
  }

  private async refreshTracks(ids: number[]): Promise<void> {
    for (let i = 0; i < ids.length; i += 1000) {
      const r = await window.api.invoke('tracks:getMany', { ids: ids.slice(i, i + 1000) })
      if (!r.ok) return
      this.remember(r.data)
      const cur = currentItem(this.snap.queue)
      if (cur) this.emit({ current: this.snap.tracks.get(cur.trackId) ?? this.snap.current })
    }
  }

  // ---------- persistensi ----------

  private scheduleSave(delay = SAVE_DEBOUNCE_MS): void {
    if (!this.snap.restored) return // jangan menimpa antrean tersimpan sebelum dipulihkan
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.lastPositionSave = Date.now()
      const position = this.engine.getSnapshot().currentTime
      void window.api
        .invoke('queue:save', { version: 1, state: this.snap.queue, positionSec: position })
        .then((r) => {
          if (!r.ok) console.error('[player] gagal menyimpan antrean:', r.error.message)
        })
    }, delay)
  }

  /** Pulihkan antrean terakhir saat app dibuka (dalam keadaan jeda, di posisi terakhir). */
  async restore(): Promise<void> {
    try {
      const r = await window.api.invoke('queue:load')
      const snap = r.ok ? parseQueueSnapshot(r.data) : null
      if (!snap || snap.state.items.length === 0) return

      // Buang item yang lagunya sudah tidak ada di pustaka.
      const ids = [...new Set(snap.state.items.map((i) => i.trackId))]
      const found = new Set<number>()
      for (let i = 0; i < ids.length; i += 1000) {
        const t = await window.api.invoke('tracks:getMany', { ids: ids.slice(i, i + 1000) })
        if (!t.ok) return
        this.remember(t.data)
        t.data.forEach((row) => found.add(row.id))
      }
      const gone = new Set(ids.filter((id) => !found.has(id)))
      const queue = gone.size > 0 ? removeTracks(snap.state, gone) : snap.state

      const cur = currentItem(queue)
      this.emit({ queue, current: cur ? (this.snap.tracks.get(cur.trackId) ?? null) : null })
      if (cur && this.snap.current?.status !== 'missing') {
        await this.engine.load(cur.trackId, {
          autoplay: false,
          startAt: gone.has(cur.trackId) ? 0 : snap.positionSec
        })
      }
    } finally {
      this.emit({ restored: true })
    }
  }
}

export const player = new Player(engine)
