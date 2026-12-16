import { useEffect, useState } from 'react'
import type { LibraryFolder } from '../../shared/types'

// Layar sementara untuk tahap 0.1–0.2: membuktikan IPC + DB jalan end-to-end.
// UI sesungguhnya dibangun di tahap 0.7.

function App(): React.JSX.Element {
  const [version, setVersion] = useState<string | null>(null)
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [trackTotal, setTrackTotal] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Dinaikkan untuk memicu muat ulang data (setelah tambah/hapus folder atau event dari main).
  const [reloadKey, setReloadKey] = useState(0)
  const reload = (): void => setReloadKey((k) => k + 1)

  useEffect(() => {
    window.api.invoke('app:ping').then((r) => {
      if (r.ok) setVersion(r.data.version)
      else setError(r.error.message)
    })
    return window.api.on('library:changed', reload)
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([
      window.api.invoke('library:listFolders'),
      window.api.invoke('tracks:list', { offset: 0, limit: 1, sort: 'title', dir: 'asc' })
    ]).then(([f, t]) => {
      if (!active) return
      if (!f.ok) return setError(f.error.message)
      if (!t.ok) return setError(t.error.message)
      setFolders(f.data)
      setTrackTotal(t.data.total)
    })
    return () => {
      active = false
    }
  }, [reloadKey])

  const onAdd = async (): Promise<void> => {
    const r = await window.api.invoke('library:addFolder')
    if (!r.ok) return setError(r.error.message)
    reload()
  }

  const onRemove = async (folder: LibraryFolder): Promise<void> => {
    if (
      !confirm(
        `Hapus folder ini dari pustaka?\n${folder.path}\n\nLagu di dalamnya ikut hilang dari pustaka (file di disk tidak dihapus).`
      )
    )
      return
    const r = await window.api.invoke('library:removeFolder', { folderId: folder.id })
    if (!r.ok) return setError(r.error.message)
    reload()
  }

  return (
    <main className="app">
      <header>
        <h1>Musicc</h1>
        <span className="muted">{version ? `v${version}` : 'menghubungkan…'}</span>
      </header>

      {error && (
        <p className="error" role="alert">
          {error} <button onClick={() => setError(null)}>Tutup</button>
        </p>
      )}

      <section>
        <div className="row">
          <h2>Folder pustaka</h2>
          <button onClick={onAdd}>Tambah folder</button>
        </div>
        {folders.length === 0 ? (
          <p className="muted">Belum ada folder.</p>
        ) : (
          <ul className="folders">
            {folders.map((f) => (
              <li key={f.id}>
                <span>{f.path}</span>
                <button onClick={() => onRemove(f)}>Hapus</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Lagu</h2>
        <p>
          {trackTotal === null ? '…' : `${trackTotal} lagu`}{' '}
          <span className="muted">(pemindai menyusul di tahap 0.4)</span>
        </p>
      </section>
    </main>
  )
}

export default App
