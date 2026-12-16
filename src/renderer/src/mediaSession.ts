import { coverUrl } from '../../shared/media'
import type { TrackRow } from '../../shared/types'
import type { AudioEngine } from './audio/engine'
import type { Player } from './audio/player'

const SEEK_STEP_S = 10

/**
 * Integrasi OS lewat Media Session API: metadata + tombol media keyboard + overlay media Windows.
 * Juga mengatur judul jendela mengikuti lagu aktif.
 */
export function installMediaSession(engine: AudioEngine, player: Player): void {
  const ms = 'mediaSession' in navigator ? navigator.mediaSession : null

  if (ms) {
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => void engine.play()],
      ['pause', () => void engine.pause()],
      ['stop', () => void engine.pause()],
      ['previoustrack', () => player.prev()],
      ['nexttrack', () => player.next()],
      ['seekto', (d) => d.seekTime !== undefined && void engine.seek(d.seekTime)],
      [
        'seekbackward',
        (d) =>
          void engine.seek(
            Math.max(0, engine.getSnapshot().currentTime - (d.seekOffset ?? SEEK_STEP_S))
          )
      ],
      [
        'seekforward',
        (d) => void engine.seek(engine.getSnapshot().currentTime + (d.seekOffset ?? SEEK_STEP_S))
      ]
    ]
    for (const [action, fn] of handlers) {
      try {
        ms.setActionHandler(action, fn)
      } catch {
        // aksi tidak didukung di platform ini
      }
    }
  }

  let lastTrack: TrackRow | null = null
  let lastCoverKey: string | null = null
  const syncMetadata = (): void => {
    const t = player.getSnapshot().current
    if (t === lastTrack && t?.coverKey === lastCoverKey) return
    lastTrack = t
    lastCoverKey = t?.coverKey ?? null
    document.title = t ? `${t.title} — ${t.artistName} · Musicc` : 'Musicc'
    if (!ms) return
    ms.metadata = t
      ? new MediaMetadata({
          title: t.title,
          artist: t.artistName,
          album: t.albumTitle ?? '',
          artwork:
            t.albumId !== null && t.coverKey
              ? [{ src: coverUrl(t.albumId, t.coverKey), sizes: '300x300', type: 'image/jpeg' }]
              : []
        })
      : null
  }

  let lastState = ''
  let lastDuration = 0
  let sentPos = 0
  let sentAt = 0
  const syncPlayback = (): void => {
    if (!ms) return
    const s = engine.getSnapshot()
    const state: MediaSessionPlaybackState =
      s.state === 'playing' ? 'playing' : s.trackId !== null ? 'paused' : 'none'
    // Posisi cukup dikirim saat status/durasi berubah atau setelah seek (posisi melompat dari
    // perkiraan); selama diputar OS memperkirakan posisi sendiri.
    const expected = sentPos + (state === 'playing' ? (performance.now() - sentAt) / 1000 : 0)
    const jumped = Math.abs(s.currentTime - expected) > 1.5
    if (state === lastState && s.duration === lastDuration && !jumped) return
    lastState = state
    lastDuration = s.duration
    sentPos = s.currentTime
    sentAt = performance.now()
    ms.playbackState = state
    if (s.duration > 0 && Number.isFinite(s.duration)) {
      try {
        ms.setPositionState({
          duration: s.duration,
          position: Math.min(s.currentTime, s.duration),
          playbackRate: 1
        })
      } catch {
        // posisi tidak valid (mis. saat berganti lagu)
      }
    }
  }

  player.subscribe(syncMetadata)
  engine.subscribe(syncPlayback)
  syncMetadata()
  syncPlayback()
}
