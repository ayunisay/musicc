import { ArrowLeft } from 'lucide-react'
import { useEffect } from 'react'
import { engine } from './audio/engine'
import { NowPlaying } from './components/NowPlaying'
import { LyricsDrawer } from './components/LyricsDrawer'
import { QueueDrawer } from './components/QueueDrawer'
import { Sidebar } from './components/Sidebar'
import { back, useView, type View } from './nav'
import { AlbumsView } from './views/AlbumsView'
import { AlbumView } from './views/AlbumView'
import { ArtistsView } from './views/ArtistsView'
import { ArtistView } from './views/ArtistView'
import { SettingsView } from './views/SettingsView'
import { TracksView } from './views/TracksView'

function renderView(v: View): React.JSX.Element {
  switch (v.name) {
    case 'tracks':
      return <TracksView />
    case 'albums':
      return <AlbumsView />
    case 'album':
      return <AlbumView key={v.id} id={v.id} />
    case 'artists':
      return <ArtistsView />
    case 'artist':
      return <ArtistView key={v.id} id={v.id} />
    case 'settings':
      return <SettingsView />
  }
}

/** Elemen yang memakai Spasi sendiri (mengetik / menekan tombol) → jangan dibajak. */
function ownsSpace(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLButtonElement) return true
  if (el instanceof HTMLInputElement) return el.type !== 'range' && el.type !== 'checkbox'
  return false
}

function App(): React.JSX.Element {
  const { view, canGoBack } = useView()

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'Space' && !e.repeat && !e.ctrlKey && !e.altKey && !ownsSpace(e.target)) {
        e.preventDefault()
        if (engine.getSnapshot().trackId !== null) void engine.toggle()
      } else if ((e.altKey && e.key === 'ArrowLeft') || e.key === 'BrowserBack') {
        back()
      }
    }
    const onMouse = (e: MouseEvent): void => {
      if (e.button === 3) back() // tombol "mundur" mouse
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mouseup', onMouse)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mouseup', onMouse)
    }
  }, [])

  return (
    <div className="shell">
      <Sidebar />
      <main className="content">
        {canGoBack && (
          <button className="back icon" onClick={back} aria-label="Kembali" title="Kembali (Alt+←)">
            <ArrowLeft size={18} aria-hidden />
          </button>
        )}
        {renderView(view)}
      </main>
      <QueueDrawer />
      <LyricsDrawer />
      <NowPlaying />
    </div>
  )
}

export default App
