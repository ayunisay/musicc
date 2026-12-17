import { Play, Shuffle } from 'lucide-react'
import { Cover } from '../components/Cover'
import { TrackList } from '../components/TrackList'
import { formatTotal, plural } from '../format'
import { useLibraryVersion } from '../library'
import { navigate } from '../nav'
import { playList, shuffleList } from '../play'
import { useIpc } from '../useIpc'

export function AlbumView({ id }: { id: number }): React.JSX.Element {
  const version = useLibraryVersion()
  const { data, error } = useIpc(
    () => window.api.invoke('albums:get', { albumId: id }),
    `album:${id}`,
    version
  )
  if (error) return <p className="view error">{error}</p>
  if (!data) return <section className="view" />

  const { album: a, tracks } = data
  const source = { kind: 'album' as const, id: a.id, label: a.title }
  const multiDisc = new Set(tracks.map((t) => t.discNo ?? 1)).size > 1
  return (
    <section className="view view-scroll" aria-label={`Album ${a.title}`}>
      <header className="detail-head">
        <Cover albumId={a.id} coverKey={a.coverKey} size={200} label={a.title} />
        <div className="detail-info">
          <span className="muted kicker">Album</span>
          <h1>{a.title}</h1>
          <p>
            <button
              className="link strong"
              onClick={() => navigate({ name: 'artist', id: a.artistId })}
            >
              {a.artistName}
            </button>
            <span className="muted">
              {a.year ? ` · ${a.year}` : ''} · {plural(a.trackCount, 'lagu')} ·{' '}
              {formatTotal(a.durationMs)}
            </span>
          </p>
          <div className="actions">
            <button
              className="primary"
              onClick={() => playList(tracks, 0, source)}
              data-action="play-all"
            >
              <Play size={16} aria-hidden /> Putar semua
            </button>
            <button onClick={() => shuffleList(tracks, source)} data-action="shuffle">
              <Shuffle size={16} aria-hidden /> Acak
            </button>
          </div>
        </div>
      </header>
      <TrackList
        tracks={tracks}
        numbering={multiDisc ? 'index' : 'track'}
        showAlbum={false}
        onPlay={(i) => playList(tracks, i, source)}
      />
    </section>
  )
}
