import { Ellipsis, GripVertical, ListMusic, Play, Shuffle } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PlaylistRow, TrackRow } from '../../../shared/types'
import { useEngine } from '../audio/useEngine'
import { TrackRowItem } from '../components/TrackRowItem'
import { formatTotal, plural } from '../format'
import { useLibraryVersion } from '../library'
import { openMenuBelow } from '../menu'
import { playList, shuffleList } from '../play'
import { usePlaylistVersion } from '../playlists'
import { showToast } from '../toast'
import { playlistActionEntries } from '../trackMenu'
import { useIpc } from '../useIpc'

// Daftar lagu playlist, virtual (playlist bisa sampai 20.000 lagu). Semua baris sudah dimuat
// (playlist:get), jadi virtualisasi cukup memotong array. Tinggi baris tetap → posisi = i × ROW.
// Ubah urutan: seret pegangan (pointer) atau Alt+↑/↓ di baris. Perubahan langsung tampil
// (optimistik), lalu disimpan lewat playlist:reorder; gagal → kembali ke data dari main.
const ROW = 36
const OVERSCAN = 10
const EDGE = 48 // jarak dari tepi atas/bawah yang memicu gulir otomatis saat menyeret
const SCROLL_STEP = 14

type Data = { playlist: PlaylistRow; tracks: TrackRow[] }

function moved<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

export function PlaylistView({ id }: { id: number }): React.JSX.Element {
  const version = useLibraryVersion() + usePlaylistVersion()
  const { data, error } = useIpc(
    () => window.api.invoke('playlist:get', { playlistId: id }),
    `playlist:${id}`,
    version
  )
  // Urutan lokal sementara; berlaku hanya selama data dari main belum berganti.
  const [local, setLocal] = useState<{ base: Data; tracks: TrackRow[] } | null>(null)
  const tracks = data && local?.base === data ? local.tracks : (data?.tracks ?? [])

  const scrollRef = useRef<HTMLDivElement>(null)
  const spaceRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 50 })
  const [drag, setDrag] = useState<{ from: number; slot: number } | null>(null)
  const focusAfter = useRef<number | null>(null)
  const activeId = useEngine().trackId

  const updateRange = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const start = Math.max(0, Math.floor(el.scrollTop / ROW) - OVERSCAN)
    const end = Math.ceil((el.scrollTop + el.clientHeight) / ROW) + OVERSCAN
    setRange((r) => (r.start === start && r.end === end ? r : { start, end }))
  }, [])

  const hasRows = tracks.length > 0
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
  }, [updateRange, hasRows])

  // Setelah pindah lewat keyboard: fokus tetap di baris yang dipindah.
  useEffect(() => {
    const trackId = focusAfter.current
    if (trackId === null) return
    focusAfter.current = null
    scrollRef.current?.querySelector<HTMLElement>(`[data-track-id="${trackId}"]`)?.focus()
  })

  if (error) return <p className="view error">{error}</p>
  if (!data) return <section className="view" />
  const p = data.playlist
  // live: antrean ikut berubah saat playlist ini diedit (M2 2.3).
  const source = { kind: 'playlist' as const, id: p.id, label: p.name, live: true }

  const save = async (next: TrackRow[]): Promise<void> => {
    setLocal({ base: data, tracks: next })
    const r = await window.api.invoke('playlist:reorder', {
      playlistId: p.id,
      trackIds: next.map((t) => t.id)
    })
    if (!r.ok) {
      setLocal(null)
      showToast(r.error.message, 'error')
    }
  }

  const remove = async (track: TrackRow): Promise<void> => {
    setLocal({ base: data, tracks: tracks.filter((t) => t !== track) })
    const r = await window.api.invoke('playlist:removeTracks', {
      playlistId: p.id,
      trackIds: [track.id]
    })
    if (!r.ok) {
      setLocal(null)
      showToast(r.error.message, 'error')
    }
  }

  const moveBy = (index: number, step: number): void => {
    const to = index + step
    if (to < 0 || to >= tracks.length) return
    focusAfter.current = tracks[index].id
    const el = scrollRef.current
    if (el) {
      // Jaga baris tujuan tetap terlihat (dan tetap dirender) sebelum fokus dipindah.
      const top = to * ROW
      if (top < el.scrollTop) el.scrollTop = top
      else if (top + ROW > el.scrollTop + el.clientHeight)
        el.scrollTop = top + ROW - el.clientHeight
    }
    void save(moved(tracks, index, to))
  }

  const startDrag = (e: React.PointerEvent, from: number): void => {
    if (e.button !== 0) return
    e.preventDefault()
    const scroll = scrollRef.current!
    const space = spaceRef.current!
    let y = e.clientY
    let slot = from
    let frame = 0
    setDrag({ from, slot })

    const tick = (): void => {
      const box = scroll.getBoundingClientRect()
      if (y < box.top + EDGE) scroll.scrollTop -= SCROLL_STEP
      else if (y > box.bottom - EDGE) scroll.scrollTop += SCROLL_STEP
      const top = space.getBoundingClientRect().top
      const next = Math.min(tracks.length, Math.max(0, Math.round((y - top) / ROW)))
      if (next !== slot) {
        slot = next
        setDrag({ from, slot })
      }
      frame = requestAnimationFrame(tick)
    }
    const onMove = (ev: PointerEvent): void => {
      y = ev.clientY
    }
    const finish = (commit: boolean): void => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      setDrag(null)
      // Slot = celah di antara baris; slot from dan from+1 berarti tidak pindah.
      if (commit && slot !== from && slot !== from + 1) {
        void save(moved(tracks, from, slot > from ? slot - 1 : slot))
      }
    }
    const onUp = (): void => finish(true)
    const onCancel = (): void => finish(false)
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        finish(false)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    frame = requestAnimationFrame(tick)
  }

  const visible: React.JSX.Element[] = []
  for (let i = range.start; i < Math.min(range.end, tracks.length); i++) {
    const t = tracks[i]
    visible.push(
      <TrackRowItem
        key={t.id}
        track={t}
        number={i + 1}
        active={t.id === activeId}
        onPlay={() => playList(tracks, i, source)}
        onRemove={() => void remove(t)}
        style={{ transform: `translateY(${i * ROW}px)` }}
        className={drag?.from === i ? 'dragging' : undefined}
        onRowKeyDown={(e) => {
          if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault()
            moveBy(i, e.key === 'ArrowUp' ? -1 : 1)
          }
        }}
        handle={
          <span
            className="drag-handle"
            onPointerDown={(e) => startDrag(e, i)}
            title="Seret untuk mengubah urutan (atau Alt+↑/↓)"
            aria-hidden
          >
            <GripVertical size={14} />
          </span>
        }
      />
    )
  }

  return (
    <section
      className={
        drag ? 'view view-tracks view-playlist is-dragging' : 'view view-tracks view-playlist'
      }
      aria-label={`Playlist ${p.name}`}
    >
      <header className="detail-head">
        <div className="cover placeholder playlist-cover" style={{ width: 140, height: 140 }}>
          <ListMusic size={52} aria-hidden />
        </div>
        <div className="detail-info">
          <span className="muted kicker">Playlist</span>
          <h1>{p.name}</h1>
          <p className="muted">
            {plural(p.trackCount, 'lagu')}
            {p.trackCount > 0 && ` · ${formatTotal(p.durationMs)}`}
          </p>
          <div className="actions">
            <button
              className="primary"
              onClick={() => playList(tracks, 0, source)}
              disabled={!hasRows}
              data-action="play-all"
            >
              <Play size={16} aria-hidden /> Putar semua
            </button>
            <button
              onClick={() => shuffleList(tracks, source)}
              disabled={!hasRows}
              data-action="shuffle"
            >
              <Shuffle size={16} aria-hidden /> Acak
            </button>
            <button
              className="icon"
              aria-label="Opsi playlist"
              title="Opsi playlist"
              aria-haspopup="menu"
              onClick={(e) => openMenuBelow(e.currentTarget, playlistActionEntries(p))}
              data-action="playlist-menu"
            >
              <Ellipsis size={18} aria-hidden />
            </button>
          </div>
        </div>
      </header>
      {!hasRows ? (
        <p className="empty muted">
          Playlist ini masih kosong. Klik kanan lagu mana saja, lalu pilih{' '}
          <strong>Tambah ke playlist</strong>.
        </p>
      ) : (
        <div className="track-table with-handle" role="table">
          <div className="track-head" role="row">
            <span className="c-handle" />
            <span className="c-num" role="columnheader">
              #
            </span>
            <span className="c-title" role="columnheader">
              Judul
            </span>
            <span className="c-artist" role="columnheader">
              Artis
            </span>
            <span className="c-dur" role="columnheader">
              Durasi
            </span>
            <span className="c-act" />
          </div>
          <div className="track-scroll" ref={scrollRef} data-virtual-scroll>
            <div className="track-space" ref={spaceRef} style={{ height: tracks.length * ROW }}>
              {visible}
              {drag && (
                <div
                  className="drop-line"
                  style={{ transform: `translateY(${drag.slot * ROW - 1}px)` }}
                  aria-hidden
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
