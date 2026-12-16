import { useState } from 'react'
import type { AlbumRow, AlbumSort } from '../../../shared/types'
import { Cover } from '../components/Cover'
import { plural } from '../format'
import { useLibraryVersion } from '../library'
import { navigate } from '../nav'
import { useIpc } from '../useIpc'

const SORTS: { value: string; label: string; sort: AlbumSort; dir: 'asc' | 'desc' }[] = [
  { value: 'title', label: 'Judul', sort: 'title', dir: 'asc' },
  { value: 'artist', label: 'Artis', sort: 'artist', dir: 'asc' },
  { value: 'year-desc', label: 'Tahun (terbaru)', sort: 'year', dir: 'desc' },
  { value: 'year-asc', label: 'Tahun (terlama)', sort: 'year', dir: 'asc' }
]

export function AlbumCard({ album: a }: { album: AlbumRow }): React.JSX.Element {
  return (
    <button
      className="album-card"
      data-album-id={a.id}
      onClick={() => navigate({ name: 'album', id: a.id })}
      title={`${a.title} — ${a.artistName}`}
    >
      <Cover albumId={a.id} coverKey={a.coverKey} size={160} label={a.title} />
      <span className="album-title">{a.title}</span>
      <span className="muted album-sub">
        {a.artistName}
        {a.year ? ` · ${a.year}` : ''}
      </span>
    </button>
  )
}

export function AlbumGrid({ albums }: { albums: AlbumRow[] }): React.JSX.Element {
  return (
    <div className="album-grid">
      {albums.map((a) => (
        <AlbumCard key={a.id} album={a} />
      ))}
    </div>
  )
}

export function AlbumsView(): React.JSX.Element {
  const [sortKey, setSortKey] = useState('title')
  const s = SORTS.find((x) => x.value === sortKey) ?? SORTS[0]
  const version = useLibraryVersion()
  const { data, error } = useIpc(
    () => window.api.invoke('albums:list', { sort: s.sort, dir: s.dir }),
    `albums:${s.value}`,
    version
  )

  return (
    <section className="view view-scroll" aria-label="Album">
      <header className="view-head">
        <h1>Album</h1>
        <span className="muted">{data ? plural(data.length, 'album') : '…'}</span>
        <label className="sort-select">
          Urutkan{' '}
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value)}>
            {SORTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </header>
      {error && <p className="error">{error}</p>}
      {data && data.length === 0 && <p className="empty muted">Belum ada album.</p>}
      {data && <AlbumGrid albums={data} />}
    </section>
  )
}
