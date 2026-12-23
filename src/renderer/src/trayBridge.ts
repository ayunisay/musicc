import type { TrayPlayback } from '../../shared/types'
import type { AudioEngine } from './audio/engine'
import type { Player } from './audio/player'

/**
 * Ikon tray (proses main): menjalankan perintah dari menunya, dan melaporkan lagu aktif +
 * status putar untuk tooltip dan label "Putar/Jeda".
 */
export function installTrayBridge(engine: AudioEngine, player: Player): void {
  window.api.on('player:command', ({ action }) => {
    if (action === 'toggle') void engine.toggle()
    else if (action === 'next') player.next()
    else if (action === 'prev') player.prev()
  })

  let last = ''
  const sync = (): void => {
    const t = player.getSnapshot().current
    const state: TrayPlayback = {
      title: t?.title ?? '',
      artist: t?.artistName ?? '',
      playing: engine.getSnapshot().state === 'playing',
      hasTrack: t !== null
    }
    const key = JSON.stringify(state)
    if (key === last) return // engine memberi kabar tiap detik (posisi); kirim hanya saat berubah
    last = key
    void window.api.invoke('tray:setPlayback', state)
  }
  player.subscribe(sync)
  engine.subscribe(sync)
  sync()
}
