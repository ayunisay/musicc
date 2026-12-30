import { X } from 'lucide-react'
import { useEffect } from 'react'
import { upcoming } from '../../../shared/queue'
import { hueFromText } from '../../../shared/trackColor'
import { player } from '../audio/player'
import { usePlayer } from '../audio/usePlayer'
import { formatTime } from '../format'
import { useStore } from '../store'
import { queueOpen } from '../ui'
import { Cover } from './Cover'

const SHOW = 100

/** Panel antrean yang bergeser dari kanan. */
export function QueueDrawer(): React.JSX.Element {
  const open = useStore(queueOpen)
  const { queue, tracks, current } = usePlayer()
  const next = upcoming(queue)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') queueOpen.set(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <aside
      className={open ? 'queue-drawer open' : 'queue-drawer'}
      aria-label="Antrean"
      aria-hidden={!open}
      inert={!open}
    >
      <div className="row">
        <h2>Antrean</h2>
        <button className="icon" onClick={() => queueOpen.set(false)} aria-label="Tutup antrean">
          <X size={18} aria-hidden />
        </button>
      </div>

      {current && (
        <>
          <h3 className="muted">Sedang diputar</h3>
          <div className="queue-item current">
            <Cover
              albumId={current.albumId}
              coverKey={current.coverKey}
              size={40}
              hue={hueFromText(current.title, current.artistName)}
            />
            <span className="q-text">
              <span className="q-title">{current.title}</span>
              <span className="muted">{current.artistName}</span>
            </span>
          </div>
        </>
      )}

      <div className="row">
        <h3 className="muted">
          Berikutnya{queue.source ? ` · dari ${queue.source.label}` : ''} ({next.length})
        </h3>
        <button onClick={() => player.clearUpcoming()} disabled={next.length === 0}>
          Kosongkan
        </button>
      </div>
      {next.length === 0 ? (
        <p className="muted">Tidak ada lagu berikutnya.</p>
      ) : (
        <ol className="queue-list" data-queue>
          {next.slice(0, SHOW).map((item) => {
            const t = tracks.get(item.trackId)
            return (
              <li
                key={item.uid}
                className="queue-item"
                data-uid={item.uid}
                data-track-id={item.trackId}
              >
                <button
                  className="q-main"
                  onClick={() => player.jumpTo(item.uid)}
                  title="Putar sekarang"
                >
                  <Cover
                    albumId={t?.albumId ?? null}
                    coverKey={t?.coverKey ?? null}
                    size={40}
                    hue={t && hueFromText(t.title, t.artistName)}
                  />
                  <span className="q-text">
                    <span className="q-title">{t?.title ?? `#${item.trackId}`}</span>
                    <span className="muted">{t?.artistName ?? ''}</span>
                  </span>
                </button>
                <span className="muted q-dur">
                  {t?.durationMs ? formatTime(t.durationMs / 1000) : ''}
                </span>
                <button
                  className="icon"
                  onClick={() => player.remove(item.uid)}
                  aria-label="Hapus dari antrean"
                >
                  <X size={18} aria-hidden />
                </button>
              </li>
            )
          })}
          {next.length > SHOW && <li className="muted">… dan {next.length - SHOW} lagi</li>}
        </ol>
      )}
    </aside>
  )
}
