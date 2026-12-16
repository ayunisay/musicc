import { upcoming } from '../../../shared/queue'
import { player } from '../audio/player'
import { usePlayer } from '../audio/usePlayer'
import { formatTime } from '../format'

const SHOW = 30

/** Panel antrean sementara (tahap 0.6): lagu berikutnya, klik untuk lompat, hapus per item. */
export function QueuePanel(): React.JSX.Element {
  const { queue, tracks } = usePlayer()
  const next = upcoming(queue)

  return (
    <section className="queue">
      <div className="row">
        <h2>
          Antrean{' '}
          <small className="muted">
            {queue.source ? `dari ${queue.source.label} · ` : ''}
            {next.length} berikutnya
          </small>
        </h2>
        <button onClick={() => player.clearUpcoming()} disabled={next.length === 0}>
          Kosongkan
        </button>
      </div>
      {next.length === 0 ? (
        <p className="muted">Tidak ada lagu berikutnya.</p>
      ) : (
        <ol className="tracks" data-queue>
          {next.slice(0, SHOW).map((item) => {
            const t = tracks.get(item.trackId)
            return (
              <li key={item.uid} data-uid={item.uid} data-track-id={item.trackId}>
                <button onClick={() => player.jumpTo(item.uid)} aria-label="Putar sekarang">
                  ▶
                </button>
                <span className="t-title">{t?.title ?? `#${item.trackId}`}</span>
                <span className="muted t-artist">{t?.artistName ?? ''}</span>
                <span className="t-dur">
                  <span className="muted">{t ? formatTime((t.durationMs ?? 0) / 1000) : ''}</span>{' '}
                  <button onClick={() => player.remove(item.uid)} aria-label="Hapus dari antrean">
                    ✕
                  </button>
                </span>
              </li>
            )
          })}
          {next.length > SHOW && <li className="muted">… dan {next.length - SHOW} lagi</li>}
        </ol>
      )}
    </section>
  )
}
