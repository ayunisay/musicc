import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'

/** Tinggi baris tetap di daftar lagu virtual (sama dengan --row-height di CSS). */
export const ROW = 36
const OVERSCAN = 10

/**
 * Rentang baris yang perlu dirender untuk daftar virtual dengan tinggi baris tetap.
 * `active` = daftar sedang tampil (dipasang ulang saat wadah gulir baru muncul).
 */
export function useVirtualRange(active: boolean): {
  scrollRef: RefObject<HTMLDivElement | null>
  range: { start: number; end: number }
} {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 50 })

  const update = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const start = Math.max(0, Math.floor(el.scrollTop / ROW) - OVERSCAN)
    const end = Math.ceil((el.scrollTop + el.clientHeight) / ROW) + OVERSCAN
    setRange((r) => (r.start === start && r.end === end ? r : { start, end }))
  }, [])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let frame = 0
    const onScroll = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        update()
      })
    }
    const ro = new ResizeObserver(onScroll)
    ro.observe(el)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      el.removeEventListener('scroll', onScroll)
    }
  }, [update, active])

  return { scrollRef, range }
}
