import type { TrackRow } from '../../../shared/types'
import { useEngine } from '../audio/useEngine'
import { TrackRowItem } from './TrackRowItem'

interface Props {
  tracks: TrackRow[]
  numbering: 'track' | 'index'
  showAlbum: boolean
  onPlay: (index: number) => void
}

/** Daftar lagu biasa (tanpa virtualisasi) untuk detail album/artis: puluhan–ratusan baris. */
export function TrackList({ tracks, numbering, showAlbum, onPlay }: Props): React.JSX.Element {
  const activeId = useEngine().trackId
  return (
    <div className={showAlbum ? 'track-table with-album' : 'track-table'} role="table">
      {tracks.map((t, i) => (
        <TrackRowItem
          key={t.id}
          track={t}
          number={numbering === 'track' ? t.trackNo : i + 1}
          active={t.id === activeId}
          showAlbum={showAlbum}
          onPlay={() => onPlay(i)}
        />
      ))}
    </div>
  )
}
