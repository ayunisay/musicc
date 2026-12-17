import { Music, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { activeLine } from '../../../shared/lrc'
import { romanizeLine } from '../../../shared/romanize'
import type { Lyrics } from '../../../shared/types'
import { engine } from '../audio/engine'
import { useEngine } from '../audio/useEngine'
import { usePlayer } from '../audio/usePlayer'
import { useStore } from '../store'
import { lyricsOpen } from '../ui'

const SHOW_ORIGINAL_KEY = 'lyrics.showOriginal'

/**
 * Panel lirik. Baris Korea/Jepang ditampilkan sebagai romanisasi (pilihan pengguna); huruf asli bisa
 * dimunculkan. Lirik bercap waktu: baris aktif disorot + digulir ke tengah; klik baris = lompat.
 */
export function LyricsDrawer(): React.JSX.Element {
  const open = useStore(lyricsOpen)
  const { current } = usePlayer()
  const s = useEngine()
  const [state, setState] = useState<{ id: number; lyrics: Lyrics | null; error?: string } | null>(
    null
  )
  const [showOriginal, setShowOriginal] = useState(
    () => localStorage.getItem(SHOW_ORIGINAL_KEY) === '1'
  )
  const listRef = useRef<HTMLOListElement>(null)

  const trackId = current?.id ?? null
  useEffect(() => {
    if (!open || trackId === null) return
    let active = true
    void window.api.invoke('lyrics:get', { trackId }).then((r) => {
      if (!active) return
      setState(
        r.ok
          ? { id: trackId, lyrics: r.data }
          : { id: trackId, lyrics: null, error: r.error.message }
      )
    })
    return () => {
      active = false
    }
  }, [open, trackId])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') lyricsOpen.set(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const loaded = state && state.id === trackId ? state : null
  const lyrics = loaded?.lyrics ?? null
  const lines = useMemo(
    () => (lyrics?.lines ?? []).map((l) => ({ ...l, roman: romanizeLine(l.text) })),
    [lyrics]
  )
  const hasRoman = lines.some((l) => l.roman !== null)
  const active = lyrics?.synced ? activeLine(lyrics.lines, s.currentTime * 1000) : -1

  useEffect(() => {
    if (!open || active < 0) return
    const el = listRef.current?.children[active] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [open, active])

  const toggleOriginal = (): void => {
    setShowOriginal((v) => {
      localStorage.setItem(SHOW_ORIGINAL_KEY, v ? '0' : '1')
      return !v
    })
  }

  let body: React.JSX.Element
  if (!current) body = <p className="muted">Tidak ada lagu yang diputar.</p>
  else if (!loaded) body = <p className="muted">Memuat…</p>
  else if (loaded.error) body = <p className="error">{loaded.error}</p>
  else if (!lyrics || lines.length === 0)
    body = (
      <div className="muted">
        <p>Lagu ini belum punya lirik.</p>
        <p className="small">
          Taruh file lirik bernama sama di samping lagunya, mis. <code>Judul.mp3</code> →{' '}
          <code>Judul.lrc</code> (bercap waktu) atau <code>Judul.txt</code>.
        </p>
      </div>
    )
  else
    body = (
      <ol className="lyrics-list" ref={listRef} data-synced={lyrics.synced}>
        {lines.map((l, i) => (
          <li
            key={i}
            className={i === active ? 'on' : undefined}
            onClick={() => l.timeMs !== null && void engine.seek(l.timeMs / 1000)}
          >
            <span className="ly-main">
              {l.roman ?? (l.text || <Music size={14} aria-label="instrumental" />)}
            </span>
            {showOriginal && l.roman !== null && <span className="ly-orig muted">{l.text}</span>}
          </li>
        ))}
      </ol>
    )

  return (
    <aside
      className={open ? 'side-drawer lyrics-drawer open' : 'side-drawer lyrics-drawer'}
      aria-label="Lirik"
      aria-hidden={!open}
      inert={!open}
    >
      <div className="row">
        <h2>Lirik</h2>
        <div className="actions">
          {hasRoman && (
            <button
              className={showOriginal ? 'toggle on' : 'toggle'}
              onClick={toggleOriginal}
              aria-pressed={showOriginal}
              title="Tampilkan huruf asli di bawah romanisasi"
            >
              Huruf asli
            </button>
          )}
          <button className="icon" onClick={() => lyricsOpen.set(false)} aria-label="Tutup lirik">
            <X size={18} aria-hidden />
          </button>
        </div>
      </div>
      {current && (
        <p className="muted small">
          {current.title} · {current.artistName}
        </p>
      )}
      {body}
    </aside>
  )
}
