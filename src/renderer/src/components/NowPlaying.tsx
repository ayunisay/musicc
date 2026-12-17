import {
  ListMusic,
  MicVocal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react'
import { useState } from 'react'
import { engine } from '../audio/engine'
import { player } from '../audio/player'
import { usePlayer } from '../audio/usePlayer'
import { useEngine } from '../audio/useEngine'
import { formatTime } from '../format'
import { navigate } from '../nav'
import { useStore } from '../store'
import { lyricsOpen, queueOpen } from '../ui'
import { Cover } from './Cover'

const REPEAT_LABEL = { off: 'Ulang: mati', all: 'Ulang: semua', one: 'Ulang: satu lagu' } as const

/** Bar pemutar di bawah: info lagu + cover, kontrol, posisi, volume, tombol antrean. */
export function NowPlaying(): React.JSX.Element {
  const s = useEngine()
  const { queue, current: track } = usePlayer()
  const open = useStore(queueOpen)
  const lyrics = useStore(lyricsOpen)
  // Nilai slider saat digeser; null = ikuti posisi engine.
  const [scrub, setScrub] = useState<number | null>(null)
  const position = scrub ?? s.currentTime
  const isPlaying = s.state === 'playing' || (s.state === 'loading' && s.trackId !== null)
  const commitSeek = (): void => {
    if (scrub !== null) void engine.seek(scrub).finally(() => setScrub(null))
  }

  return (
    <footer className="now-playing" data-state={s.state}>
      <div className="np-track">
        {track ? (
          <>
            <button
              className="np-cover"
              onClick={() =>
                track.albumId !== null && navigate({ name: 'album', id: track.albumId })
              }
              disabled={track.albumId === null}
              aria-label="Buka album"
            >
              <Cover
                albumId={track.albumId}
                coverKey={track.coverKey}
                size={52}
                label={track.albumTitle ?? ''}
              />
            </button>
            <div className="np-text">
              <strong className="np-title" title={track.title}>
                {track.title}
              </strong>
              <button
                className="link muted"
                onClick={() => navigate({ name: 'artist', id: track.artistId })}
              >
                {track.artistName}
              </button>
              {s.state === 'error' && <span className="np-error">{s.error}</span>}
            </div>
          </>
        ) : (
          <span className="muted">Pilih lagu untuk diputar</span>
        )}
      </div>

      <div className="np-center">
        <div className="np-controls">
          <button
            className={queue.shuffle ? 'icon toggle on' : 'icon toggle'}
            onClick={() => player.toggleShuffle()}
            aria-pressed={queue.shuffle}
            aria-label="Acak"
            title="Acak"
          >
            <Shuffle size={18} aria-hidden />
          </button>
          <button
            className="icon"
            onClick={() => player.prev()}
            disabled={queue.items.length === 0}
            aria-label="Sebelumnya"
          >
            <SkipBack size={18} aria-hidden />
          </button>
          <button
            className="play"
            onClick={() => void engine.toggle()}
            disabled={s.trackId === null}
            aria-label={isPlaying ? 'Jeda' : 'Putar'}
          >
            {isPlaying ? <Pause size={20} aria-hidden /> : <Play size={20} aria-hidden />}
          </button>
          <button
            className="icon"
            onClick={() => player.next()}
            disabled={queue.items.length === 0}
            aria-label="Berikutnya"
          >
            <SkipForward size={18} aria-hidden />
          </button>
          <button
            className={queue.repeat !== 'off' ? 'icon toggle on' : 'icon toggle'}
            onClick={() => player.cycleRepeat()}
            aria-label={REPEAT_LABEL[queue.repeat]}
            title={REPEAT_LABEL[queue.repeat]}
            data-repeat={queue.repeat}
          >
            {queue.repeat === 'one' ? (
              <Repeat1 size={18} aria-hidden />
            ) : (
              <Repeat size={18} aria-hidden />
            )}
          </button>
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
            onPointerUp={commitSeek}
            onKeyUp={commitSeek}
          />
          <span className="np-time">{formatTime(s.duration)}</span>
        </div>
      </div>

      <div className="np-right">
        <label className="np-volume">
          {s.volume === 0 ? (
            <VolumeX size={18} aria-hidden />
          ) : s.volume < 0.5 ? (
            <Volume1 size={18} aria-hidden />
          ) : (
            <Volume2 size={18} aria-hidden />
          )}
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
        <button
          className={lyrics ? 'icon toggle on' : 'icon toggle'}
          onClick={() => lyricsOpen.set((o) => !o)}
          aria-pressed={lyrics}
          aria-label="Lirik"
          title="Lirik"
          data-action="lyrics"
        >
          <MicVocal size={18} aria-hidden />
        </button>
        <button
          className={open ? 'icon toggle on' : 'icon toggle'}
          onClick={() => queueOpen.set((o) => !o)}
          aria-pressed={open}
          aria-label="Antrean"
          title="Antrean"
          data-action="queue"
        >
          <ListMusic size={18} aria-hidden />
        </button>
      </div>
    </footer>
  )
}
