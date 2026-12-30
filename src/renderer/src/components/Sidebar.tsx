import {
  Copy,
  Heart,
  ListMusic,
  Music,
  Plus,
  Settings,
  Sparkles,
  Users,
  type LucideIcon
} from 'lucide-react'
import { useDuplicateCount } from '../duplicates'
import { openMenu } from '../menu'
import { goRoot, rootOf, useView, type View } from '../nav'
import { createPlaylistFlow, usePlaylists } from '../playlists'
import { playlistActionEntries } from '../trackMenu'

const ITEMS: { name: View['name']; label: string; icon: LucideIcon }[] = [
  { name: 'tracks', label: 'Lagu', icon: Music },
  { name: 'artists', label: 'Artis', icon: Users },
  { name: 'recap', label: 'Rekap', icon: Sparkles }
]

export function Sidebar(): React.JSX.Element {
  const { view } = useView()
  const lists = usePlaylists()
  const duplicates = useDuplicateCount()
  const active = rootOf(view)
  const item = (
    name: View['name'],
    label: string,
    Icon: LucideIcon,
    badge?: number
  ): React.JSX.Element => (
    <li key={name}>
      <button
        className={active === name ? 'nav-item on' : 'nav-item'}
        aria-current={active === name ? 'page' : undefined}
        onClick={() => goRoot({ name } as View)}
        data-nav={name}
      >
        <span className="nav-icon" aria-hidden>
          <Icon size={18} />
        </span>
        {label}
        {badge !== undefined && (
          <span className="nav-badge" aria-label={`${badge} kelompok`}>
            {badge}
          </span>
        )}
      </button>
    </li>
  )
  return (
    <nav className="sidebar" aria-label="Navigasi">
      <div className="brand">Musicc</div>
      <ul>
        {ITEMS.map((i) => item(i.name, i.label, i.icon))}
        {duplicates > 0 && item('duplicates', 'Lagu dobel', Copy, duplicates)}
      </ul>
      <div className="nav-heading-row">
        <h2 className="nav-heading muted">Playlist</h2>
        <button
          className="icon"
          onClick={() => createPlaylistFlow()}
          aria-label="Buat playlist"
          title="Buat playlist"
          data-action="new-playlist"
        >
          <Plus size={16} aria-hidden />
        </button>
      </div>
      <ul className="nav-playlists">{item('liked', 'Disukai', Heart)}</ul>
      {lists.length > 0 && (
        <ul className="nav-playlists">
          {lists.map((p) => {
            const on = view.name === 'playlist' && view.id === p.id
            return (
              <li key={p.id}>
                <button
                  className={on ? 'nav-item on' : 'nav-item'}
                  aria-current={on ? 'page' : undefined}
                  onClick={() => goRoot({ name: 'playlist', id: p.id })}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    openMenu(e.clientX, e.clientY, playlistActionEntries(p))
                  }}
                  title={p.name}
                  data-playlist-id={p.id}
                >
                  <span className="nav-icon" aria-hidden>
                    <ListMusic size={18} />
                  </span>
                  <span className="nav-label">{p.name}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <ul className="nav-bottom">{item('settings', 'Pengaturan', Settings)}</ul>
    </nav>
  )
}
