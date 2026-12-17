import { createStore } from './store'

/** Panel antrean (geser dari kanan) terbuka/tertutup. */
export const queueOpen = createStore(false)

/** Panel lirik (geser dari kanan); membuka satu panel menutup panel lain. */
export const lyricsOpen = createStore(false)
queueOpen.subscribe(() => queueOpen.get() && lyricsOpen.set(false))
lyricsOpen.subscribe(() => lyricsOpen.get() && queueOpen.set(false))
