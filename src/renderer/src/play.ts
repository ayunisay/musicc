import type { QueueSource } from '../../shared/queue'
import type { TrackRow } from '../../shared/types'
import { player } from './audio/player'

const playable = (tracks: TrackRow[]): TrackRow[] => tracks.filter((t) => t.status !== 'missing')

/** Putar daftar (lagu yang filenya hilang dilewati), mulai dari `tracks[index]`. */
export function playList(tracks: TrackRow[], index: number, source: QueueSource): void {
  const list = playable(tracks)
  if (list.length === 0) return
  player.playTracks(list, Math.max(0, list.indexOf(tracks[index])), source)
}

export function shuffleList(tracks: TrackRow[], source: QueueSource): void {
  player.playShuffled(playable(tracks), source)
}
