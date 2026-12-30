import { coverUrl } from '../../shared/media'
import { hueFromPixels, hueFromText, nearestHue } from '../../shared/trackColor'
import type { TrackRow } from '../../shared/types'
import { player } from './audio/player'
import { createStore, useStore } from './store'

/**
 * Warna app mengikuti lagu yang diputar (docs/specs/warna-lagu.md). Rona ditulis ke `--track-hue`
 * di <html>; main.css menurunkan semua warna dari situ selama atribut `data-track-color` ada.
 */

const enabledStore = createStore<boolean | null>(null)
const SAMPLE = 32

let appliedHue: number | null = null
let currentKey: string | null = null
let seq = 0

/** Rona dominan cover; null bila tanpa cover, gagal dimuat, atau hitam-putih. */
async function coverHue(t: TrackRow): Promise<number | null> {
  if (t.albumId === null || !t.coverKey) return null
  try {
    const res = await fetch(coverUrl(t.albumId, t.coverKey))
    if (!res.ok) return null
    const bitmap = await createImageBitmap(await res.blob())
    const ctx = new OffscreenCanvas(SAMPLE, SAMPLE).getContext('2d')
    ctx?.drawImage(bitmap, 0, 0, SAMPLE, SAMPLE)
    bitmap.close()
    return ctx ? hueFromPixels(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data) : null
  } catch {
    return null
  }
}

function applyHue(hue: number | null): void {
  const root = document.documentElement
  if (hue === null) {
    appliedHue = null
    root.removeAttribute('data-track-color')
    root.style.removeProperty('--track-hue')
    return
  }
  appliedHue = appliedHue === null ? hue : nearestHue(appliedHue, hue)
  root.style.setProperty('--track-hue', String(appliedHue))
  root.setAttribute('data-track-color', '')
}

async function update(): Promise<void> {
  const t = enabledStore.get() ? player.getSnapshot().current : null
  const key = t && JSON.stringify([t.id, t.title, t.artistName, t.albumId, t.coverKey])
  if (key === currentKey) return
  currentKey = key
  const mine = ++seq
  const hue = t && ((await coverHue(t)) ?? hueFromText(t.title, t.artistName))
  if (mine === seq) applyHue(hue) // lagu sudah berganti lagi → abaikan
}

let started = false

export async function startTrackColor(): Promise<void> {
  if (started) return
  started = true
  player.subscribe(() => void update())
  const r = await window.api.invoke('settings:getTrackColor')
  enabledStore.set(r.ok ? r.data : true)
  await update()
}

/** null = belum dimuat dari pengaturan. */
export function useTrackColorEnabled(): boolean | null {
  return useStore(enabledStore)
}

export async function setTrackColorEnabled(enabled: boolean): Promise<void> {
  const prev = enabledStore.get()
  enabledStore.set(enabled)
  void update()
  const r = await window.api.invoke('settings:setTrackColor', { enabled })
  if (r.ok) return
  enabledStore.set(prev)
  void update()
  throw new Error(r.error.message)
}
