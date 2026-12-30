import { Music } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { coverUrl } from '../../../shared/media'

interface Props {
  albumId: number | null
  coverKey: string | null
  size: number
  round?: boolean
  label?: string
  /** Rona placeholder (dari hueFromText); hanya terlihat saat "warna ikut lagu" aktif. */
  hue?: number
}

/** Thumbnail cover album; placeholder bila album tanpa cover atau gambarnya gagal dimuat. */
export function Cover({
  albumId,
  coverKey,
  size,
  round,
  label = '',
  hue
}: Props): React.JSX.Element {
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const cls = round ? 'cover round' : 'cover'
  const style = { width: size, height: size }
  if (albumId === null || !coverKey || failedKey === coverKey) {
    return (
      <div
        className={hue === undefined ? `${cls} placeholder` : `${cls} placeholder tinted`}
        style={hue === undefined ? style : ({ ...style, '--cover-hue': hue } as CSSProperties)}
        role="img"
        aria-label={label}
      >
        <Music size={Math.max(12, Math.round(size * 0.4))} aria-hidden />
      </div>
    )
  }
  return (
    <img
      className={cls}
      style={style}
      src={coverUrl(albumId, coverKey)}
      alt={label}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailedKey(coverKey)}
    />
  )
}
