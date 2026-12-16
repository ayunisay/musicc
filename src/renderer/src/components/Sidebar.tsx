import { goRoot, rootOf, useView, type View } from '../nav'

const ITEMS: { name: View['name']; label: string; icon: string }[] = [
  { name: 'tracks', label: 'Lagu', icon: '♫' },
  { name: 'albums', label: 'Album', icon: '◫' },
  { name: 'artists', label: 'Artis', icon: '☺' }
]

export function Sidebar(): React.JSX.Element {
  const { view } = useView()
  const active = rootOf(view)
  const item = (name: View['name'], label: string, icon: string): React.JSX.Element => (
    <li key={name}>
      <button
        className={active === name ? 'nav-item on' : 'nav-item'}
        aria-current={active === name ? 'page' : undefined}
        onClick={() => goRoot({ name } as View)}
        data-nav={name}
      >
        <span className="nav-icon" aria-hidden>
          {icon}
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
      <ul className="nav-bottom">{item('settings', 'Pengaturan', '⚙')}</ul>
    </nav>
  )
}
