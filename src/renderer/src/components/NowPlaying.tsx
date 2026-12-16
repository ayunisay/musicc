import { useState } from 'react'
import type { TrackRow } from '../../../shared/types'
import { engine } from '../audio/engine'
import { useEngine } from '../audio/useEngine'
import { formatTime } from '../format'

/** Bar pemutar sementara (tahap 0.5). Versi final di tahap 0.7. */
export function NowPlaying({ track }: { track: TrackRow | null }): React.JSX.Element {
  const s = useEngine()
  // Nilai slider saat digeser; null = ikuti posisi engine.
  const [scrub, setScrub] = useState<number | null>(null)
  const position = scrub ?? s.currentTime
  const isPlaying = s.state === 'playing' || (s.state === 'loading' && s.trackId !== null)

  return (
    <footer className="now-playing" data-state={s.state}>
      <button
        className="play"
        onClick={() => void engine.toggle()}
        disabled={s.trackId === null}
        aria-label={isPlaying ? 'Jeda' : 'Putar'}
      >
        {isPlaying ? '❚❚' : '▶'}
      </button>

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
