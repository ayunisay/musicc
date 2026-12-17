import { ChevronDown, ChevronUp } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { TrackRow, TrackSort } from '../../../shared/types'
import { player } from '../audio/player'
import { useEngine } from '../audio/useEngine'
import { TrackRowItem, TrackRowSkeleton } from '../components/TrackRowItem'
import { plural } from '../format'
import { useLibraryVersion } from '../library'

// Tabel lagu virtual: hanya baris yang terlihat (+ cadangan) yang dirender, dan data diambil
// per blok sesuai posisi scroll. Tinggi baris tetap → posisi baris = index × ROW_HEIGHT.
const ROW_HEIGHT = 36
const BLOCK = 200 // ≤ 500 (batas tracks:list)
const OVERSCAN = 10

type Dir = 'asc' | 'desc'
interface Blocks {
  key: string
  total: number | null
  rows: Map<number, TrackRow[]>
}

const COLUMNS: { sort: TrackSort | null; label: string; cls: string }[] = [
  { sort: null, label: '#', cls: 'c-num' },
  { sort: 'title', label: 'Judul', cls: 'c-title' },
  { sort: 'artist', label: 'Artis', cls: 'c-artist' },
  { sort: 'album', label: 'Album', cls: 'c-album' },
  { sort: 'duration', label: 'Durasi', cls: 'c-dur' }
]

/** Mengambil blok-blok yang menutupi [start, end) dan menyimpannya per kunci (sortir + versi). */
function useTrackBlocks(sort: TrackSort, dir: Dir, start: number, end: number): Blocks {
  const version = useLibraryVersion()
  const key = `${sort}|${dir}|${version}`
  const [store, setStore] = useState<Blocks>({ key: '', total: null, rows: new Map() })
  const pending = useRef(new Set<string>())

  useEffect(() => {
    const loaded = store.key === key ? store.rows : null
    const first = Math.floor(start / BLOCK)
    const last = Math.floor(Math.max(start, end - 1) / BLOCK)
    for (let b = first; b <= last; b++) {
      const id = `${key}#${b}`
      if (loaded?.has(b) || pending.current.has(id)) continue
      pending.current.add(id)
      void window.api
        .invoke('tracks:list', { offset: b * BLOCK, limit: BLOCK, sort, dir })
        .then((r) => {
          pending.current.delete(id)
          if (!r.ok) return console.error('[tracks]', r.error.message)
          setStore((prev) => {
            const rows = new Map(prev.key === key ? prev.rows : [])
            rows.set(b, r.data.items)
            return { key, total: r.data.total, rows }
          })
        })
    }
  }, [key, sort, dir, start, end, store])

  // Saat kunci berganti, tampilkan total lama (tinggi scroll tidak melompat) dengan baris kosong.
  return store.key === key ? store : { key, total: store.total, rows: new Map() }
}

export function TracksView(): React.JSX.Element {
  const [sort, setSort] = useState<{ sort: TrackSort; dir: Dir }>({ sort: 'title', dir: 'asc' })
  const [range, setRange] = useState({ start: 0, end: 50 })
  const scrollRef = useRef<HTMLDivElement>(null)
  const activeId = useEngine().trackId
  const { total, rows } = useTrackBlocks(sort.sort, sort.dir, range.start, range.end)

  const updateRange = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const start = Math.max(0, Math.floor(el.scrollTop / ROW_HEIGHT) - OVERSCAN)
    const end = Math.ceil((el.scrollTop + el.clientHeight) / ROW_HEIGHT) + OVERSCAN
    setRange((r) => (r.start === start && r.end === end ? r : { start, end }))
  }, [])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let frame = 0
    const onScroll = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        updateRange()
      })
    }
    const ro = new ResizeObserver(onScroll)
    ro.observe(el)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      el.removeEventListener('scroll', onScroll)
    }
  }, [updateRange])

  const rowAt = (i: number): TrackRow | undefined => rows.get(Math.floor(i / BLOCK))?.[i % BLOCK]

  const playFrom = async (track: TrackRow): Promise<void> => {
    const r = await window.api.invoke('tracks:ids', { sort: sort.sort, dir: sort.dir })
    if (!r.ok) return console.error('[tracks]', r.error.message)
    const idx = r.data.indexOf(track.id)
    if (idx < 0) return
    player.playIds(r.data, idx, { kind: 'library', label: 'Semua lagu' }, [track])
  }

  const onSort = (s: TrackSort): void => {
    setSort((p) => ({ sort: s, dir: p.sort === s && p.dir === 'asc' ? 'desc' : 'asc' }))
    scrollRef.current?.scrollTo({ top: 0 })
  }

  const count = total ?? 0
  const visible: React.JSX.Element[] = []
  for (let i = range.start; i < Math.min(range.end, count); i++) {
    const style = { transform: `translateY(${i * ROW_HEIGHT}px)` }
    const t = rowAt(i)
    visible.push(
      t ? (
        <TrackRowItem
          key={i}
          track={t}
          number={i + 1}
          active={t.id === activeId}
          showAlbum
          onPlay={() => void playFrom(t)}
          style={style}
        />
      ) : (
        <TrackRowSkeleton key={i} style={style} />
      )
    )
  }

  return (
    <section className="view view-tracks" aria-label="Semua lagu">
      <header className="view-head">
        <h1>Lagu</h1>
        <span className="muted">{total === null ? '…' : plural(total, 'lagu')}</span>
      </header>
      {total === 0 ? (
        <p className="empty muted">
          Belum ada lagu. Tambahkan folder musik di <strong>Pengaturan</strong>.
        </p>
      ) : (
        <div className="track-table with-album" role="table">
          <div className="track-head" role="row">
            {COLUMNS.map((c) => (
              <span key={c.label} className={c.cls} role="columnheader">
                {c.sort ? (
                  <button
                    className={sort.sort === c.sort ? 'sort on' : 'sort'}
                    onClick={() => onSort(c.sort!)}
                    aria-sort={
                      sort.sort === c.sort
                        ? sort.dir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : undefined
                    }
                  >
                    {c.label}
                    {sort.sort === c.sort &&
                      (sort.dir === 'asc' ? (
                        <ChevronUp size={14} aria-hidden />
                      ) : (
                        <ChevronDown size={14} aria-hidden />
                      ))}
                  </button>
                ) : (
                  c.label
                )}
              </span>
            ))}
            <span className="c-act" />
          </div>
          <div className="track-scroll" ref={scrollRef} data-virtual-scroll>
            <div className="track-space" style={{ height: count * ROW_HEIGHT }}>
              {visible}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
