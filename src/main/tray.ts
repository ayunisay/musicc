import { Menu, Tray, nativeImage, type BrowserWindow } from 'electron'
import type { TrayCommand, TrayPlayback } from '../shared/types'
import { EMPTY_PLAYBACK, trayMenuTemplate, trayTooltip } from './trayMenu'

let tray: Tray | null = null
let playback: TrayPlayback = EMPTY_PLAYBACK
let deps: TrayDeps | null = null

export interface TrayDeps {
  iconPath: string
  window(): BrowserWindow | null
  command(action: TrayCommand): void
  quit(): void
}

/** Ikon tray: 16 px untuk layar 100%, 32 px untuk layar 200% (supaya tidak buram). */
function trayImage(iconPath: string): Electron.NativeImage {
  const src = nativeImage.createFromPath(iconPath)
  const img = nativeImage.createEmpty()
  for (const scaleFactor of [1, 1.5, 2]) {
    const size = Math.round(16 * scaleFactor)
    const rep = src.resize({ width: size, height: size, quality: 'best' })
    img.addRepresentation({ scaleFactor, width: size, height: size, buffer: rep.toPNG() })
  }
  return img
}

export function showWindow(): void {
  const win = deps?.window()
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function refresh(): void {
  if (!tray || !deps) return
  const d = deps
  tray.setToolTip(trayTooltip(playback))
  tray.setContextMenu(
    Menu.buildFromTemplate(
      trayMenuTemplate(playback, { command: d.command, show: showWindow, quit: d.quit })
    )
  )
}

export function createTray(d: TrayDeps): void {
  if (tray) return
  deps = d
  tray = new Tray(trayImage(d.iconPath))
  tray.on('click', showWindow)
  tray.on('double-click', showWindow)
  refresh()
}

export function hasTray(): boolean {
  return tray !== null && !tray.isDestroyed()
}

export function setTrayPlayback(p: TrayPlayback): void {
  const same =
    p.title === playback.title &&
    p.artist === playback.artist &&
    p.playing === playback.playing &&
    p.hasTrack === playback.hasTrack
  playback = p
  if (!same) refresh()
}

/** Pemberitahuan Windows bahwa Musicc tetap berjalan setelah jendelanya ditutup. */
export function showTrayHint(): void {
  if (!tray || process.platform !== 'win32') return
  tray.displayBalloon({
    title: 'Musicc masih berjalan',
    content:
      'Musik tetap diputar. Klik ikon Musicc di dekat jam untuk membuka lagi, atau klik kanan → Keluar untuk menutup.',
    iconType: 'info'
  })
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}
