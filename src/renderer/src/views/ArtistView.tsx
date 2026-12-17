import { Play, Shuffle } from 'lucide-react'
import { Cover } from '../components/Cover'
import { TrackList } from '../components/TrackList'
import { plural } from '../format'
import { useLibraryVersion } from '../library'
import { playList, shuffleList } from '../play'
import { useIpc } from '../useIpc'
import { AlbumGrid } from './AlbumsView'

export function ArtistView({ id }: { id: number }): React.JSX.Element {
  const version = useLibraryVersion()
  const { data, error } = useIpc(
    () => window.api.invoke('artists:get', { artistId: id }),
    `artist:${id}`,
    version
  )
  if (error) return <p className="view error">{error}</p>
  if (!data) return <section className="view" />

  const { artist: a, albums, tracks } = data
  const source = { kind: 'artist' as const, id: a.id, label: a.name }
  return (
    <section className="view view-scroll" aria-label={`Artis ${a.name}`}>
      <header className="detail-head">
        <Cover albumId={a.coverAlbumId} coverKey={a.coverKey} size={160} round label={a.name} />
        <div className="detail-info">
          <span className="muted kicker">Artis</span>
          <h1>{a.name}</h1>
          <p className="muted">
            {plural(a.albumCount, 'album')} · {plural(a.trackCount, 'lagu')}
          </p>
          <div className="actions">
            <button
              className="primary"
              onClick={() => playList(tracks, 0, source)}
              disabled={tracks.length === 0}
              data-action="play-all"
            >
              <Play size={16} aria-hidden /> Putar semua
            </button>
            <button
              onClick={() => shuffleList(tracks, source)}
              disabled={tracks.length === 0}
              data-action="shuffle"
            >
              <Shuffle size={16} aria-hidden /> Acak
            </button>
          </div>
        </div>
      </header>
      {albums.length > 0 && (
        <>
          <h2 className="section-title">Album</h2>
          <AlbumGrid albums={albums} />
        </>
      )}
      {tracks.length > 0 && (
        <>
          <h2 className="section-title">Lagu</h2>
          <TrackList
            tracks={tracks}
            numbering="index"
            showAlbum
            onPlay={(i) => playList(tracks, i, source)}
          />
        </>
      )}
    </section>
  )
}
