import type { MenuItemConstructorOptions } from 'electron'
import type { TrayCommand, TrayPlayback } from '../shared/types'

/** Batas tooltip ikon tray Windows: 127 karakter. */
const TOOLTIP_MAX = 127

export const EMPTY_PLAYBACK: TrayPlayback = {
  title: '',
  artist: '',
  playing: false,
  hasTrack: false
}

const nowPlaying = (p: TrayPlayback): string => (p.artist ? `${p.title} — ${p.artist}` : p.title)

export function trayTooltip(p: TrayPlayback): string {
  if (!p.hasTrack) return 'Musicc'
  const full = `${nowPlaying(p)} · Musicc`
  return full.length <= TOOLTIP_MAX ? full : `${full.slice(0, TOOLTIP_MAX - 1)}…`
}

/** `&` di label menu Windows dianggap penanda shortcut huruf; `&&` menampilkan `&` apa adanya. */
const escapeLabel = (s: string): string => s.replace(/&/g, '&&')

export interface TrayActions {
  command(action: TrayCommand): void
  show(): void
  quit(): void
}

export function trayMenuTemplate(p: TrayPlayback, a: TrayActions): MenuItemConstructorOptions[] {
  const label = p.hasTrack ? nowPlaying(p) : 'Tidak ada lagu'
  return [
    { label: escapeLabel(label.length > 60 ? `${label.slice(0, 59)}…` : label), enabled: false },
    { type: 'separator' },
    {
      label: p.playing ? 'Jeda' : 'Putar',
      enabled: p.hasTrack,
      click: () => a.command('toggle')
    },
    { label: 'Berikutnya', enabled: p.hasTrack, click: () => a.command('next') },
    { label: 'Sebelumnya', enabled: p.hasTrack, click: () => a.command('prev') },
    { type: 'separator' },
    { label: 'Tampilkan Musicc', click: () => a.show() },
    { label: 'Keluar', click: () => a.quit() }
  ]
}
