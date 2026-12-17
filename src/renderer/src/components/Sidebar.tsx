import { Disc3, Music, Settings, Users, type LucideIcon } from 'lucide-react'
import { goRoot, rootOf, useView, type View } from '../nav'

const ITEMS: { name: View['name']; label: string; icon: LucideIcon }[] = [
  { name: 'tracks', label: 'Lagu', icon: Music },
  { name: 'albums', label: 'Album', icon: Disc3 },
  { name: 'artists', label: 'Artis', icon: Users }
]

export function Sidebar(): React.JSX.Element {
  const { view } = useView()
  const active = rootOf(view)
  const item = (name: View['name'], label: string, Icon: LucideIcon): React.JSX.Element => (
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
      </button>
    </li>
  )
  return (
    <nav className="sidebar" aria-label="Navigasi">
      <div className="brand">Musicc</div>
      <ul>{ITEMS.map((i) => item(i.name, i.label, i.icon))}</ul>
      <h2 className="nav-heading muted">Playlist</h2>
      <p className="nav-soon muted">Segera hadir</p>
      <ul className="nav-bottom">{item('settings', 'Pengaturan', Settings)}</ul>
    </nav>
  )
}
