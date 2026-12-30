import { useEffect, useState } from 'react'
import type { EventContract } from '../../../shared/ipc-contract'
import type { LibraryFolder, LoudnessStats, ThemePref, UpdateStatus } from '../../../shared/types'
import { plural } from '../format'
import { askConfirm } from '../dialog'
import { bumpLibraryVersion, useLibraryVersion } from '../library'
import { useIpc } from '../useIpc'
import { loudnessAnalyzer, setNormalizeEnabled, useNormalizeEnabled } from '../loudness'
import { setTrackColorEnabled, useTrackColorEnabled } from '../trackColor'
import { checkForUpdates, installUpdate, useUpdateStatus } from '../updates'

type ScanProgress = EventContract['library:scanProgress']

const THEMES: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'Ikut sistem' },
  { value: 'light', label: 'Terang' },
  { value: 'dark', label: 'Gelap' }
]

function describeProgress(p: ScanProgress | undefined, f: LibraryFolder): string {
  if (p && p.phase === 'walking') return `Menelusuri… ${p.scanned} file ditemukan`
  if (p && p.phase === 'reading') return `Membaca tag… ${p.scanned}/${p.total ?? '?'}`
  if (f.lastScannedAt) return `Terakhir dipindai ${new Date(f.lastScannedAt).toLocaleString()}`
  return 'Belum dipindai'
}

/** Pengaturan: folder pustaka (pindahan dari layar sementara 0.1–0.6). */
export function SettingsView(): React.JSX.Element {
  const version = useLibraryVersion()
  const [progress, setProgress] = useState<Record<number, ScanProgress>>({})
  const [error, setError] = useState<string | null>(null)
  const [appVersion, setAppVersion] = useState<string | null>(null)
  const [theme, setTheme] = useState<ThemePref | null>(null)

  const folders = useIpc(() => window.api.invoke('library:listFolders'), 'folders', version)
  const counts = useIpc(
    async () => {
      const [all, missing] = await Promise.all([
        window.api.invoke('tracks:list', { offset: 0, limit: 1, sort: 'title', dir: 'asc' }),
        window.api.invoke('tracks:list', {
          offset: 0,
          limit: 1,
          sort: 'title',
          dir: 'asc',
          status: 'missing'
        })
      ])
      if (!all.ok) return all
      return {
        ok: true as const,
        data: { total: all.data.total, missing: missing.ok ? missing.data.total : 0 }
      }
    },
    'counts',
    version
  )

  useEffect(() => {
    void window.api.invoke('app:ping').then((r) => r.ok && setAppVersion(r.data.version))
    void window.api.invoke('settings:getTheme').then((r) => r.ok && setTheme(r.data))
    return window.api.on('library:scanProgress', (p) => {
      setProgress((prev) => ({ ...prev, [p.folderId]: p }))
      if (p.phase === 'done') bumpLibraryVersion() // perbarui "terakhir dipindai"
    })
  }, [])

  const onTheme = async (value: ThemePref): Promise<void> => {
    setTheme(value) // langsung terasa; dikembalikan bila gagal disimpan
    const r = await window.api.invoke('settings:setTheme', { theme: value })
    if (r.ok) return setTheme(r.data)
    setError(r.error.message)
    const cur = await window.api.invoke('settings:getTheme')
    if (cur.ok) setTheme(cur.data)
  }

  const onAdd = async (): Promise<void> => {
    const r = await window.api.invoke('library:addFolder')
    if (!r.ok) return setError(r.error.message)
    bumpLibraryVersion()
  }

  const onRescan = async (): Promise<void> => {
    const r = await window.api.invoke('library:rescan', {})
    if (!r.ok) setError(r.error.message)
  }

  const onRemove = async (folder: LibraryFolder): Promise<void> => {
    const usage = await window.api.invoke('library:folderPlaylistUsage', { folderId: folder.id })
    const ok = await askConfirm({
      title: 'Hapus folder dari pustaka?',
      message: 'Lagu di dalam folder ini ikut hilang dari pustaka. File di disk tidak dihapus.',
      detail: folder.path,
      warning:
        usage.ok && usage.data.tracks > 0
          ? `${plural(usage.data.tracks, 'lagu')} dari folder ini ada di ${plural(usage.data.playlists, 'playlist')} dan akan ikut hilang dari playlist tersebut.`
          : undefined,
      confirm: 'Hapus folder',
      danger: true,
      icon: 'folder'
    })
    if (!ok) return
    const r = await window.api.invoke('library:removeFolder', { folderId: folder.id })
    if (!r.ok) return setError(r.error.message)
    bumpLibraryVersion()
  }

  const list = folders.data ?? []
  return (
    <section className="view view-scroll settings" aria-label="Pengaturan">
      <header className="view-head">
        <h1>Pengaturan</h1>
      </header>

      {error && (
        <p className="error" role="alert">
          {error} <button onClick={() => setError(null)}>Tutup</button>
        </p>
      )}

      <div className="row">
        <h2>Folder pustaka</h2>
        <div className="actions">
          <button onClick={onRescan} disabled={list.length === 0}>
            Pindai ulang
          </button>
          <button className="primary" onClick={onAdd}>
            Tambah folder
          </button>
        </div>
      </div>
      {list.length === 0 ? (
        <p className="muted">Belum ada folder. Tambahkan folder berisi file musik.</p>
      ) : (
        <ul className="folders">
          {list.map((f) => (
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
      {counts.data && (
        <p className="muted">
          {plural(counts.data.total, 'lagu')}
          {counts.data.missing > 0 && ` · ${plural(counts.data.missing, 'file hilang')}`}
        </p>
      )}

      <h2>Tampilan</h2>
      <div className="theme-choice" role="group" aria-label="Tema">
        {THEMES.map((t) => (
          <button
            key={t.value}
            className={theme === t.value ? 'toggle on' : 'toggle'}
            aria-pressed={theme === t.value}
            onClick={() => void onTheme(t.value)}
            data-theme-choice={t.value}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="muted small">
        {theme === 'system'
          ? 'Mengikuti pengaturan Windows (terang/gelap).'
          : 'Dipilih manual; pengaturan Windows diabaikan.'}
      </p>

      <TrackColorSection onError={setError} />

      <h2>Jendela</h2>
      <CloseToTraySection onError={setError} />

      <h2>Pemutaran</h2>
      <NormalizeSection version={version} onError={setError} />

      <h2>Pembaruan</h2>
      <UpdateSection appVersion={appVersion} />
    </section>
  )
}

/** Sakelar warna app mengikuti lagu yang diputar. */
function TrackColorSection({ onError }: { onError: (msg: string) => void }): React.JSX.Element {
  const enabled = useTrackColorEnabled()
  return (
    <>
      <div className="theme-choice" role="group" aria-label="Warna ikut lagu">
        {[
          { value: true, label: 'Warna ikut lagu' },
          { value: false, label: 'Warna tetap' }
        ].map((o) => (
          <button
            key={o.label}
            className={enabled === o.value ? 'toggle on' : 'toggle'}
            aria-pressed={enabled === o.value}
            disabled={enabled === null}
            onClick={() => setTrackColorEnabled(o.value).catch((e: Error) => onError(e.message))}
            data-track-color-choice={o.value ? 'on' : 'off'}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="muted small">
        {enabled === false
          ? 'Musicc selalu memakai warna biru bawaan.'
          : 'Tiap lagu punya warnanya sendiri, diambil dari cover, atau dari judul dan artis bila tanpa cover.'}
      </p>
    </>
  )
}

function describeUpdate(u: UpdateStatus): string {
  switch (u.state) {
    case 'disabled':
      return 'Pembaruan otomatis hanya aktif di Musicc yang dipasang lewat installer.'
    case 'idle':
      return 'Musicc memeriksa pembaruan otomatis saat dibuka.'
    case 'checking':
      return 'Memeriksa pembaruan…'
    case 'none':
      return 'Musicc sudah versi terbaru.'
    case 'downloading':
      return `Mengunduh versi ${u.version}… ${u.percent}%`
    case 'ready':
      return `Versi ${u.version} sudah diunduh. Dipasang saat Musicc ditutup, atau sekarang.`
    case 'error':
      return u.message
  }
}

function UpdateSection({ appVersion }: { appVersion: string | null }): React.JSX.Element {
  const u = useUpdateStatus()
  return (
    <div className="update-box" data-update-state={u.state}>
      <div>
        <strong>Musicc {appVersion ? `v${appVersion}` : ''}</strong>
        <p className="muted small" role="status">
          {describeUpdate(u)}
        </p>
      </div>
      {u.state === 'ready' ? (
        <button className="primary" onClick={installUpdate} data-action="install-update">
          Mulai ulang &amp; perbarui
        </button>
      ) : (
        u.state !== 'disabled' && (
          <button
            onClick={() => void checkForUpdates()}
            disabled={u.state === 'checking' || u.state === 'downloading'}
            data-action="check-update"
          >
            Periksa pembaruan
          </button>
        )
      )}
    </div>
  )
}

function describeLoudness(s: LoudnessStats): string {
  if (s.total === 0) return 'Belum ada lagu.'
  if (s.done >= s.total) {
    return s.failed > 0
      ? `Semua lagu sudah dianalisis (${plural(s.failed, 'lagu')} tidak bisa dibaca, diputar dengan volume asli).`
      : 'Semua lagu sudah dianalisis.'
  }
  return `${s.done} / ${s.total} lagu dianalisis. Lagu yang belum dianalisis diputar dengan volume asli.`
}

/** Sakelar normalisasi volume + kemajuan analisis (normalisasi volume N4). */
/** Tombol X: sembunyikan ke tray (musik tetap jalan) atau tutup Musicc. */
function CloseToTraySection({ onError }: { onError: (msg: string) => void }): React.JSX.Element {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  useEffect(() => {
    void window.api.invoke('settings:getCloseToTray').then((r) => r.ok && setEnabled(r.data))
  }, [])

  const onToggle = async (value: boolean): Promise<void> => {
    const r = await window.api.invoke('settings:setCloseToTray', { enabled: value })
    if (r.ok) setEnabled(r.data)
    else onError(r.error.message)
  }

  return (
    <>
      <div className="theme-choice" role="group" aria-label="Tombol tutup jendela">
        {[
          { value: true, label: 'Sembunyikan ke tray' },
          { value: false, label: 'Tutup Musicc' }
        ].map((o) => (
          <button
            key={o.label}
            className={enabled === o.value ? 'toggle on' : 'toggle'}
            aria-pressed={enabled === o.value}
            disabled={enabled === null}
            onClick={() => void onToggle(o.value)}
            data-close-to-tray={o.value ? 'on' : 'off'}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="muted small">
        {enabled === false
          ? 'Tombol X menutup Musicc dan musik berhenti.'
          : 'Tombol X menyembunyikan jendela; musik tetap diputar. Buka lagi lewat ikon Musicc di dekat jam, atau klik kanan ikonnya → Keluar untuk menutup.'}
      </p>
    </>
  )
}

function NormalizeSection({
  version,
  onError
}: {
  version: number
  onError: (msg: string) => void
}): React.JSX.Element {
  const enabled = useNormalizeEnabled()
  const [analyzed, setAnalyzed] = useState(0)
  useEffect(() => loudnessAnalyzer.onAnalyzed(() => setAnalyzed((n) => n + 1)), [])
  const stats = useIpc(() => window.api.invoke('loudness:stats'), 'loudness', version + analyzed)

  const onToggle = (value: boolean): void => {
    setNormalizeEnabled(value).catch((err: Error) => onError(err.message))
  }

  return (
    <>
      <div className="theme-choice" role="group" aria-label="Normalisasi volume">
        {[
          { value: true, label: 'Normalisasi aktif' },
          { value: false, label: 'Mati' }
        ].map((o) => (
          <button
            key={o.label}
            className={enabled === o.value ? 'toggle on' : 'toggle'}
            aria-pressed={enabled === o.value}
            disabled={enabled === null}
            onClick={() => onToggle(o.value)}
            data-normalize={o.value ? 'on' : 'off'}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="muted small">
        {enabled === false
          ? 'Lagu diputar dengan volume aslinya.'
          : 'Volume semua lagu disamakan, jadi tidak ada lagu yang tiba-tiba terlalu pelan atau keras. File lagu tidak diubah.'}
      </p>
      {enabled !== false && stats.data && (
        <p className="muted small" data-loudness-stats>
          {describeLoudness(stats.data)}
        </p>
      )}
    </>
  )
}
