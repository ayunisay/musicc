import { AudioLines, Play } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { TrackRow } from '../../../shared/types'
import { player } from '../audio/player'
import { formatTime } from '../format'
import { navigate } from '../nav'

interface Props {
  track: TrackRow
  /** Angka di kolom pertama (nomor urut atau nomor track). */
  number: number | null
  active: boolean
  showAlbum: boolean
  onPlay: () => void
  style?: CSSProperties
}

/** Satu baris lagu. Klik ganda / Enter = putar. Dipakai tabel virtual & daftar detail. */
export function TrackRowItem({
  track: t,
  number,
  active,
  showAlbum,
  onPlay,
  style
}: Props): React.JSX.Element {
  const playable = t.status !== 'missing'
  const cls = ['track-row', active && 'active', t.status !== 'ok' && t.status].filter(Boolean)
  return (
    <div
      className={cls.join(' ')}
      style={style}
      data-track-id={t.id}
      role="row"
      tabIndex={0}
      aria-disabled={!playable}
      onDoubleClick={() => playable && onPlay()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && playable) onPlay()
      }}
    >
      <span className="c-num">
        <button
          className="row-play"
          onClick={onPlay}
          disabled={!playable}
          aria-label={`Putar ${t.title}`}
          tabIndex={-1}
        >
          <Play size={14} aria-hidden />
        </button>
        <span className="num">
          {active ? <AudioLines size={14} aria-label="Sedang diputar" /> : (number ?? '')}
        </span>
      </span>
      <span className="c-title" title={t.title}>
        {t.title}
        {t.status === 'missing' && <span className="badge">file hilang</span>}
        {t.status === 'error' && <span className="badge">rusak</span>}
      </span>
      <span className="c-artist">
        <button
          className="link"
          tabIndex={-1}
          onClick={() => navigate({ name: 'artist', id: t.artistId })}
        >
          {t.artistName}
        </button>
      </span>
      {showAlbum && (
        <span className="c-album">
          {t.albumId !== null && (
            <button
              className="link"
              tabIndex={-1}
              onClick={() => navigate({ name: 'album', id: t.albumId! })}
            >
              {t.albumTitle}
            </button>
          )}
        </span>
      )}
      <span className="c-dur">{t.durationMs !== null ? formatTime(t.durationMs / 1000) : ''}</span>
      <span className="c-act">
        <button
          className="icon"
          onClick={() => player.enqueue([t], 'end')}
          disabled={!playable}
          aria-label={`Tambahkan ${t.title} ke antrean`}
          title="Tambahkan ke antrean"
          tabIndex={-1}
        >
          +
        </button>
      </span>
    </div>
  )
}

/** Baris kosong (data blok belum datang) di tabel virtual. */
export function TrackRowSkeleton({ style }: { style?: CSSProperties }): React.JSX.Element {
  return (
    <div className="track-row skeleton" style={style} aria-hidden>
      <span className="c-num" />
      <span className="c-title">
        <i />
      </span>
    </div>
  )
}
