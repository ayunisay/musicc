import { Heart } from 'lucide-react'
import type { TrackRow } from '../../../shared/types'
import { toggleLike, useLiked } from '../favorites'

/** Tombol ❤: isi penuh bila lagu disukai. */
export function LikeButton({
  track,
  size = 16,
  tabIndex
}: {
  track: TrackRow
  size?: number
  tabIndex?: number
}): React.JSX.Element {
  const on = useLiked(track.id)
  return (
    <button
      className={on ? 'icon like on' : 'icon like'}
      onClick={(e) => {
        e.stopPropagation()
        toggleLike(track)
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      aria-pressed={on}
      aria-label={on ? `Hapus ${track.title} dari Disukai` : `Sukai ${track.title}`}
      title={on ? 'Hapus dari Disukai' : 'Sukai'}
      tabIndex={tabIndex}
      data-action="like"
    >
      <Heart size={size} fill={on ? 'currentColor' : 'none'} aria-hidden />
    </button>
  )
}
