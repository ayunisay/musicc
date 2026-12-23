import { Copy, FolderOpen, Play, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { DuplicateGroup, DuplicateTrack } from '../../../shared/types'
import { askConfirm } from '../dialog'
import { refreshDuplicates } from '../duplicates'
import { useFavoritesVersion } from '../favorites'
import { formatTime, plural } from '../format'
import { useLibraryVersion } from '../library'
import { playList } from '../play'
import { showToast } from '../toast'
import { useIpc } from '../useIpc'

const SOURCE = { kind: 'library' as const, label: 'Lagu dobel' }

const kbps = (t: DuplicateTrack): string =>
  t.bitrate ? `${Math.round(t.bitrate / 1000)} kbps` : 'bitrate ?'

const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1).replace('.', ',')} MB`

function usage(t: DuplicateTrack): string | null {
  const parts: string[] = []
  if (t.playlistCount > 0) parts.push(`di ${plural(t.playlistCount, 'playlist')}`)
  if (t.liked) parts.push('disukai')
  return parts.length > 0 ? parts.join(' · ') : null
}

/** Salinan tujuan playlist + ❤ saat `t` dibuang: yang disarankan, atau terbaik di antara sisanya. */
function keeperFor(g: DuplicateGroup, t: DuplicateTrack): DuplicateTrack {
  const keep = g.tracks.find((x) => x.keep)
  if (keep && keep.id !== t.id) return keep
  return g.tracks
    .filter((x) => x.id !== t.id)
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0) || b.fileSize - a.fileSize)[0]
}

async function reveal(trackId: number): Promise<void> {
  const r = await window.api.invoke('tracks:reveal', { trackId })
  if (!r.ok) showToast(r.error.message, 'error')
}

export function DuplicatesView(): React.JSX.Element {
  const [local, setLocal] = useState(0)
  const version = useLibraryVersion() + useFavoritesVersion() + local
  const { data, error } = useIpc(() => window.api.invoke('duplicates:list'), 'duplicates', version)
  const [busy, setBusy] = useState(false)

  if (error) return <p className="view error">{error}</p>
  if (!data) return <section className="view" />

  const trash = async (g: DuplicateGroup, t: DuplicateTrack): Promise<void> => {
    const keep = keeperFor(g, t)
    const used = usage(t)
    const ok = await askConfirm({
      title: 'Buang ke Recycle Bin?',
      message: `"${t.title}" (${kbps(t)}) dipindah ke Recycle Bin dan hilang dari pustaka. Masih bisa dikembalikan dari Recycle Bin.`,
      detail: `${t.folder}\\${t.fileName}`,
      warning: used
        ? `Lagu ini ${used}. Semuanya dipindah ke salinan ${kbps(keep)} yang disimpan.`
        : undefined,
      confirm: 'Buang',
      danger: true,
      icon: 'trash'
    })
    if (!ok) return
    setBusy(true)
    const r = await window.api.invoke('duplicates:trash', { trackId: t.id, keepId: keep.id })
    setBusy(false)
    if (!r.ok) {
      showToast(r.error.message, 'error')
      return
    }
    showToast(`"${t.title}" dipindah ke Recycle Bin`)
    // library:changed dari main juga menyegarkan daftar + jumlah di sidebar.
  }

  const ignore = async (g: DuplicateGroup): Promise<void> => {
    const r = await window.api.invoke('duplicates:ignore', { trackIds: g.tracks.map((t) => t.id) })
    if (!r.ok) {
      showToast(r.error.message, 'error')
      return
    }
    setLocal((n) => n + 1)
    void refreshDuplicates()
  }

  return (
    <section className="view view-scroll duplicates" aria-label="Lagu dobel">
      <h1>Lagu dobel</h1>
      {data.length === 0 ? (
        <p className="empty muted">Tidak ada lagu dobel. 🎉</p>
      ) : (
        <p className="muted">
          {plural(data.length, 'lagu')} punya salinan lebih dari satu. Buang salinan yang tidak
          perlu: file dipindah ke Recycle Bin, dan playlist serta ❤-nya pindah ke salinan yang
          disimpan.
        </p>
      )}
      {data.map((g) => (
        <article
          key={g.tracks.map((t) => t.id).join('-')}
          className="dup-group"
          data-dup-kind={g.kind}
        >
          <header className="dup-head">
            <span className={`dup-kind ${g.kind}`}>
              <Copy size={14} aria-hidden />
              {g.kind === 'exact' ? 'Identik' : 'Kemungkinan sama'}
            </span>
            <span className="muted small">
              {g.kind === 'exact'
                ? 'Isi audionya persis sama.'
                : 'Judul dan artis sama, durasinya hampir sama.'}
            </span>
            {g.kind === 'similar' && (
              <button
                className="dup-ignore"
                onClick={() => void ignore(g)}
                disabled={busy}
                data-action="not-duplicate"
              >
                Bukan dobel
              </button>
            )}
          </header>
          <ul className="dup-tracks">
            {g.tracks.map((t, i) => (
              <li key={t.id} className="dup-track" data-track-id={t.id}>
                <button
                  className="icon"
                  aria-label={`Putar ${t.title}`}
                  onClick={() => playList(g.tracks, i, SOURCE)}
                >
                  <Play size={16} aria-hidden />
                </button>
                <div className="dup-info">
                  <div className="dup-title">
                    <span className="truncate">{t.title}</span>
                    <span className="muted"> — {t.artistName}</span>
                    {t.keep && <span className="dup-badge">Disarankan disimpan</span>}
                  </div>
                  <div className="muted small">
                    {t.durationMs !== null ? formatTime(t.durationMs / 1000) : '–'} · {kbps(t)} ·{' '}
                    {megabytes(t.fileSize)}
                    {usage(t) && ` · ${usage(t)}`}
                  </div>
                  <div className="muted small truncate" title={`${t.folder}\\${t.fileName}`}>
                    {t.folder}\{t.fileName}
                  </div>
                </div>
                <button
                  className="icon"
                  aria-label="Buka di Explorer"
                  title="Buka di Explorer"
                  onClick={() => void reveal(t.id)}
                >
                  <FolderOpen size={16} aria-hidden />
                </button>
                <button
                  className="dup-trash"
                  onClick={() => void trash(g, t)}
                  disabled={busy}
                  data-action="trash"
                >
                  <Trash2 size={14} aria-hidden /> Buang
                </button>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  )
}
