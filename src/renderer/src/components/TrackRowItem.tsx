import { AudioLines, Play, X } from 'lucide-react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import type { TrackRow } from '../../../shared/types'
import { player } from '../audio/player'
import { formatTime } from '../format'
import { navigate } from '../nav'
import { LikeButton } from './LikeButton'
import { openTrackMenu } from '../trackMenu'

interface Props {
  track: TrackRow
  /** Angka di kolom pertama (nomor urut atau nomor track). */
  number: number | null
  active: boolean
  onPlay: () => void
  style?: CSSProperties
  /** View playlist: tombol "hapus dari playlist" menggantikan "+ antrean". */
  onRemove?: () => void
  /** Sel pertama tambahan (pegangan drag di view playlist). */
  handle?: ReactNode
  /** Dipanggil sebelum penanganan Enter bawaan (mis. Alt+↑/↓ untuk memindah). */
  onRowKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  className?: string
}

/** Satu baris lagu. Klik ganda / Enter = putar. Dipakai tabel virtual & daftar detail. */
export function TrackRowItem({
  track: t,
  number,
  active,
  onPlay,
  style,
  onRemove,
  handle,
  onRowKeyDown,
  className
}: Props): React.JSX.Element {
  const playable = t.status !== 'missing'
  const cls = ['track-row', active && 'active', t.status !== 'ok' && t.status, className].filter(
    Boolean
  )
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
        onRowKeyDown?.(e)
        if (e.defaultPrevented) return
        if (e.key === 'Enter' && playable) onPlay()
        else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault()
          const r = e.currentTarget.getBoundingClientRect()
          openTrackMenu(r.left + 40, r.bottom, t, { onPlay, onRemove })
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.currentTarget.focus()
        openTrackMenu(e.clientX, e.clientY, t, { onPlay, onRemove })
      }}
    >
      {handle !== undefined && <span className="c-handle">{handle}</span>}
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
      <span className="c-like">
        <LikeButton track={t} tabIndex={-1} />
      </span>
      <span className="c-dur">{t.durationMs !== null ? formatTime(t.durationMs / 1000) : ''}</span>
      <span className="c-act">
        {onRemove ? (
          <button
            className="icon"
            onClick={onRemove}
            aria-label={`Hapus ${t.title} dari playlist`}
            title="Hapus dari playlist"
            tabIndex={-1}
          >
            <X size={14} aria-hidden />
          </button>
        ) : (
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
        )}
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
