import { Heart, Play, Shuffle } from 'lucide-react'
import { useEngine } from '../audio/useEngine'
import { TrackRowItem } from '../components/TrackRowItem'
import { useFavoritesVersion } from '../favorites'
import { formatTotal, plural } from '../format'
import { useLibraryVersion } from '../library'
import { playList, shuffleList } from '../play'
import { useIpc } from '../useIpc'
import { ROW, useVirtualRange } from '../useVirtualRange'

// "Disukai": semua lagu favorit, terbaru disukai dulu (tanpa ubah urutan manual).
// live: antrean ikut berubah saat favorit berubah (mekanisme M2 2.3).
const SOURCE = { kind: 'liked' as const, label: 'Disukai', live: true }

export function LikedView(): React.JSX.Element {
  const version = useLibraryVersion() + useFavoritesVersion()
  const { data, error } = useIpc(() => window.api.invoke('favorites:list'), 'liked', version)
  const tracks = data ?? []
  const hasRows = tracks.length > 0
  const { scrollRef, range } = useVirtualRange(hasRows)
  const activeId = useEngine().trackId

  if (error) return <p className="view error">{error}</p>
  if (!data) return <section className="view" />

  const durationMs = tracks.reduce((sum, t) => sum + (t.durationMs ?? 0), 0)
  const visible: React.JSX.Element[] = []
  for (let i = range.start; i < Math.min(range.end, tracks.length); i++) {
    const t = tracks[i]
    visible.push(
      <TrackRowItem
        key={t.id}
        track={t}
        number={i + 1}
        active={t.id === activeId}
        onPlay={() => playList(tracks, i, SOURCE)}
        style={{ transform: `translateY(${i * ROW}px)` }}
      />
    )
  }

  return (
    <section className="view view-tracks view-liked" aria-label="Lagu yang disukai">
      <header className="detail-head">
        <div className="cover liked-cover" style={{ width: 140, height: 140 }}>
          <Heart size={56} fill="currentColor" aria-hidden />
        </div>
        <div className="detail-info">
          <span className="muted kicker">Playlist otomatis</span>
          <h1>Disukai</h1>
          <p className="muted">
            {plural(tracks.length, 'lagu')}
            {hasRows && ` · ${formatTotal(durationMs)}`}
          </p>
          <div className="actions">
            <button
              className="primary"
              onClick={() => playList(tracks, 0, SOURCE)}
              disabled={!hasRows}
              data-action="play-all"
            >
              <Play size={16} aria-hidden /> Putar semua
            </button>
            <button
              onClick={() => shuffleList(tracks, SOURCE)}
              disabled={!hasRows}
              data-action="shuffle"
            >
              <Shuffle size={16} aria-hidden /> Acak
            </button>
          </div>
        </div>
      </header>
      {!hasRows ? (
        <p className="empty muted">
          Belum ada lagu yang disukai. Klik ikon <Heart size={14} aria-label="hati" /> di baris lagu
          atau di pemutar bawah.
        </p>
      ) : (
        <div className="track-table" role="table">
          <div className="track-head" role="row">
            <span className="c-num" role="columnheader">
              #
            </span>
            <span className="c-title" role="columnheader">
              Judul
            </span>
            <span className="c-artist" role="columnheader">
              Artis
            </span>
            <span className="c-like" />
            <span className="c-dur" role="columnheader">
              Durasi
            </span>
            <span className="c-act" />
          </div>
          <div className="track-scroll" ref={scrollRef} data-virtual-scroll>
            <div className="track-space" style={{ height: tracks.length * ROW }}>
              {visible}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
