import { Menu, Tray, nativeImage, nativeTheme, type BrowserWindow } from 'electron'
import type { TrayCommand, TrayPlayback } from '../shared/types'
import { EMPTY_PLAYBACK, trayMenuTemplate, trayTooltip } from './trayMenu'
import { encodePng, glyphPixels, thumbarSpec, type Glyph } from './thumbarIcons'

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
  refreshThumbar()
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
  const buttonsChanged = p.playing !== playback.playing || p.hasTrack !== playback.hasTrack
  playback = p
  if (!same) refresh()
  if (buttonsChanged) refreshThumbar()
}

const glyphCache = new Map<string, Electron.NativeImage>()

/** Ikon tombol thumbnail: putih di taskbar gelap, hitam di taskbar terang; 16 px ×1–2. */
function glyphImage(glyph: Glyph, dark: boolean): Electron.NativeImage {
  const key = `${glyph}:${dark}`
  const cached = glyphCache.get(key)
  if (cached) return cached
  const rgb: [number, number, number] = dark ? [255, 255, 255] : [32, 32, 32]
  const img = nativeImage.createEmpty()
  for (const scaleFactor of [1, 1.25, 1.5, 2]) {
    const size = Math.round(16 * scaleFactor)
    const buffer = encodePng(glyphPixels(glyph, size, rgb), size, size)
    img.addRepresentation({ scaleFactor, width: size, height: size, buffer })
  }
  glyphCache.set(key, img)
  return img
}

/**
 * Tombol ⏮ ⏯ ⏭ di thumbnail taskbar (khusus Windows). Dipasang ulang saat jendela muncul lagi
 * (setelah disembunyikan ke tray) dan saat tema taskbar berganti.
 */
export function refreshThumbar(): void {
  if (process.platform !== 'win32' || !deps) return
  const d = deps
  const win = d.window()
  if (!win || win.isDestroyed()) return
  const dark = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI
  win.setThumbarButtons(
    thumbarSpec(playback).map((b) => ({
      icon: glyphImage(b.glyph, dark),
      tooltip: b.tooltip,
      // Jangan tulis ['enabled']: Electron 44 menolaknya (setThumbarButtons → false, tombol tidak
      // dipasang) walau dokumentasinya menyebut itu nilai bawaan. Kosong = aktif.
      flags: b.enabled ? [] : ['disabled'],
      click: () => d.command(b.action)
    }))
  )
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
