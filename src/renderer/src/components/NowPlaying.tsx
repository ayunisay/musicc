import { useState } from 'react'
import { engine } from '../audio/engine'
import { player } from '../audio/player'
import { usePlayer } from '../audio/usePlayer'
import { useEngine } from '../audio/useEngine'
import { formatTime } from '../format'

const REPEAT_LABEL = { off: 'Ulang: mati', all: 'Ulang: semua', one: 'Ulang: satu lagu' } as const

/** Bar pemutar sementara (tahap 0.5–0.6). Versi final di tahap 0.7. */
export function NowPlaying(): React.JSX.Element {
  const s = useEngine()
  const { queue, current: track } = usePlayer()
  // Nilai slider saat digeser; null = ikuti posisi engine.
  const [scrub, setScrub] = useState<number | null>(null)
  const position = scrub ?? s.currentTime
  const isPlaying = s.state === 'playing' || (s.state === 'loading' && s.trackId !== null)

  return (
    <footer className="now-playing" data-state={s.state}>
      <div className="np-controls">
        <button
          className={queue.shuffle ? 'toggle on' : 'toggle'}
          onClick={() => player.toggleShuffle()}
          aria-pressed={queue.shuffle}
          aria-label="Acak"
          title="Acak"
        >
          🔀
        </button>
        <button
          onClick={() => player.prev()}
          disabled={queue.items.length === 0}
          aria-label="Sebelumnya"
        >
          ⏮
        </button>
        <button
          className="play"
          onClick={() => void engine.toggle()}
          disabled={s.trackId === null}
          aria-label={isPlaying ? 'Jeda' : 'Putar'}
        >
          {isPlaying ? '❚❚' : '▶'}
        </button>
        <button
          onClick={() => player.next()}
          disabled={queue.items.length === 0}
          aria-label="Berikutnya"
        >
          ⏭
        </button>
        <button
          className={queue.repeat !== 'off' ? 'toggle on' : 'toggle'}
          onClick={() => player.cycleRepeat()}
          aria-label={REPEAT_LABEL[queue.repeat]}
          title={REPEAT_LABEL[queue.repeat]}
          data-repeat={queue.repeat}
        >
          {queue.repeat === 'one' ? '🔂' : '🔁'}
        </button>
      </div>

      <div className="np-main">
        <div className="np-title">
          {track ? (
            <>
              <strong>{track.title}</strong> <span className="muted">— {track.artistName}</span>
            </>
          ) : (
            <span className="muted">Pilih lagu untuk diputar</span>
          )}
          {s.state === 'error' && <span className="np-error"> · {s.error}</span>}
        </div>
        <div className="np-seek">
          <span className="np-time">{formatTime(position)}</span>
          <input
            type="range"
            min={0}
            max={s.duration || 0}
            step={0.1}
            value={Math.min(position, s.duration || 0)}
            disabled={!s.duration}
            aria-label="Posisi"
            onChange={(e) => setScrub(Number(e.target.value))}
            onPointerUp={() => {
              if (scrub !== null) void engine.seek(scrub).finally(() => setScrub(null))
            }}
            onKeyUp={() => {
              if (scrub !== null) void engine.seek(scrub).finally(() => setScrub(null))
            }}
          />
          <span className="np-time">{formatTime(s.duration)}</span>
        </div>
      </div>

      <label className="np-volume">
        <span aria-hidden>🔊</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={s.volume}
          aria-label="Volume"
          onChange={(e) => engine.setVolume(Number(e.target.value))}
        />
      </label>
    </footer>
  )
}
