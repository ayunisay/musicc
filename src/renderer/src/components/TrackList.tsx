import type { TrackRow } from '../../../shared/types'
import { useEngine } from '../audio/useEngine'
import { TrackRowItem } from './TrackRowItem'

interface Props {
  tracks: TrackRow[]
  numbering: 'track' | 'index'
  onPlay: (index: number) => void
}

/** Daftar lagu biasa (tanpa virtualisasi) untuk detail artis: puluhan–ratusan baris. */
export function TrackList({ tracks, numbering, onPlay }: Props): React.JSX.Element {
  const activeId = useEngine().trackId
  return (
    <div className="track-table" role="table">
      {tracks.map((t, i) => (
        <TrackRowItem
          key={t.id}
          track={t}
          number={numbering === 'track' ? t.trackNo : i + 1}
          active={t.id === activeId}
          onPlay={() => onPlay(i)}
        />
      ))}
    </div>
  )
}
