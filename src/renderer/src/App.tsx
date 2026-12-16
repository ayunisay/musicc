import { useEffect, useState } from 'react'
import type { EventContract } from '../../shared/ipc-contract'
import type { LibraryFolder, TrackRow } from '../../shared/types'
import { player } from './audio/player'
import { useEngine } from './audio/useEngine'
import { NowPlaying } from './components/NowPlaying'
import { QueuePanel } from './components/QueuePanel'
import { formatTime } from './format'

const LIST_LIMIT = 200

type ScanProgress = EventContract['library:scanProgress']

// Layar sementara untuk tahap 0.1–0.6: membuktikan IPC, DB, pemindai, pemutaran, dan antrean jalan end-to-end.
// UI sesungguhnya dibangun di tahap 0.7.

function describeProgress(p: ScanProgress | undefined, f: LibraryFolder): string {
  if (p && p.phase === 'walking') return `Menelusuri… ${p.scanned} file ditemukan`
  if (p && p.phase === 'reading') return `Membaca tag… ${p.scanned}/${p.total ?? '?'}`
  if (f.lastScannedAt) return `Terakhir dipindai ${new Date(f.lastScannedAt).toLocaleString()}`
  return 'Belum dipindai'
}

function App(): React.JSX.Element {
  const [version, setVersion] = useState<string | null>(null)
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [trackTotal, setTrackTotal] = useState<number | null>(null)
  const [tracks, setTracks] = useState<TrackRow[]>([])
  const playback = useEngine()
  const [missingTotal, setMissingTotal] = useState(0)
  const [progress, setProgress] = useState<Record<number, ScanProgress>>({})
  const [error, setError] = useState<string | null>(null)
  // Dinaikkan untuk memicu muat ulang data (setelah tambah/hapus folder atau event dari main).
  const [reloadKey, setReloadKey] = useState(0)
  const reload = (): void => setReloadKey((k) => k + 1)

  useEffect(() => {
    window.api.invoke('app:ping').then((r) => {
      if (r.ok) setVersion(r.data.version)
      else setError(r.error.message)
    })
    const offChanged = window.api.on('library:changed', reload)
    const offProgress = window.api.on('library:scanProgress', (p) => {
      setProgress((prev) => ({ ...prev, [p.folderId]: p }))
      if (p.phase === 'done') reload() // perbarui "terakhir dipindai"
    })
    return () => {
      offChanged()
      offProgress()
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([
      window.api.invoke('library:listFolders'),
      window.api.invoke('tracks:list', { offset: 0, limit: LIST_LIMIT, sort: 'title', dir: 'asc' }),
      window.api.invoke('tracks:list', {
        offset: 0,
        limit: 1,
        sort: 'title',
        dir: 'asc',
        status: 'missing'
      })
    ]).then(([f, t, m]) => {
      if (!active) return
      if (!f.ok) return setError(f.error.message)
      if (!t.ok) return setError(t.error.message)
      setFolders(f.data)
      setTrackTotal(t.data.total)
      setTracks(t.data.items)
      if (m.ok) setMissingTotal(m.data.total)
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

  // Klik lagu = putar daftar yang tampil mulai dari lagu itu (antrean diganti).
  const onPlay = (index: number): void => {
    const playable = tracks.filter((t) => t.status !== 'missing')
    const start = playable.indexOf(tracks[index])
    player.playTracks(playable, Math.max(0, start), { kind: 'library', label: 'Pustaka' })
  }

  const onRescan = async (): Promise<void> => {
    const r = await window.api.invoke('library:rescan', {})
    if (!r.ok) setError(r.error.message)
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
          <div>
            <button onClick={onRescan} disabled={folders.length === 0}>
              Pindai ulang
            </button>{' '}
            <button onClick={onAdd}>Tambah folder</button>
          </div>
        </div>
        {folders.length === 0 ? (
          <p className="muted">Belum ada folder.</p>
        ) : (
          <ul className="folders">
            {folders.map((f) => (
              <li key={f.id}>
                <span>
                  {f.path}
                  <br />
                  <small className="muted">{describeProgress(progress[f.id], f)}</small>
                </span>
                <button onClick={() => onRemove(f)}>Hapus</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Lagu</h2>
        <p>
          {trackTotal === null ? '…' : `${trackTotal} lagu`}
          {missingTotal > 0 && <span className="muted"> · {missingTotal} file hilang</span>}
          {trackTotal !== null && trackTotal > LIST_LIMIT && (
            <span className="muted"> · menampilkan {LIST_LIMIT} pertama</span>
          )}
        </p>
        <ol className="tracks">
          {tracks.map((t, i) => (
            <li
              key={t.id}
              data-track-id={t.id}
              className={playback.trackId === t.id ? 'active' : undefined}
            >
              <button
                onClick={() => onPlay(i)}
                disabled={t.status === 'missing'}
                aria-label={`Putar ${t.title}`}
              >
                ▶
              </button>
              <span className="t-title">{t.title}</span>
              <span className="muted t-artist">{t.artistName}</span>
              <span className="muted t-dur">
                {t.status === 'ok' ? formatTime((t.durationMs ?? 0) / 1000) : t.status}{' '}
                <button
                  onClick={() => player.enqueue([t], 'end')}
                  disabled={t.status === 'missing'}
                  aria-label={`Tambahkan ${t.title} ke antrean`}
                  title="Tambahkan ke antrean"
                >
                  +
                </button>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <QueuePanel />
      <NowPlaying />
    </main>
  )
}

export default App
