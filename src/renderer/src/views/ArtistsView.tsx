import { Cover } from '../components/Cover'
import { plural } from '../format'
import { useLibraryVersion } from '../library'
import { navigate } from '../nav'
import { useIpc } from '../useIpc'

export function ArtistsView(): React.JSX.Element {
  const version = useLibraryVersion()
  const { data, error } = useIpc(() => window.api.invoke('artists:list'), 'artists', version)
  return (
    <section className="view view-scroll" aria-label="Artis">
      <header className="view-head">
        <h1>Artis</h1>
        <span className="muted">{data ? plural(data.length, 'artis') : '…'}</span>
      </header>
      {error && <p className="error">{error}</p>}
      {data && data.length === 0 && <p className="empty muted">Belum ada artis.</p>}
      <ul className="artist-list">
        {data?.map((a) => (
          <li key={a.id}>
            <button
              className="artist-item"
              data-artist-id={a.id}
              onClick={() => navigate({ name: 'artist', id: a.id })}
            >
              <Cover
                albumId={a.coverAlbumId}
                coverKey={a.coverKey}
                size={44}
                round
                label={a.name}
              />
              <span className="artist-name">{a.name}</span>
              <span className="muted">
                {plural(a.albumCount, 'album')} · {plural(a.trackCount, 'lagu')}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
