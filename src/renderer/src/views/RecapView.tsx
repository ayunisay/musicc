import { Play } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { hueFromText } from '../../../shared/trackColor'
import type { TrackRow } from '../../../shared/types'
import { Cover } from '../components/Cover'
import { formatTotal, plural } from '../format'
import { useLibraryVersion } from '../library'
import { navigate } from '../nav'
import { playList } from '../play'
import { usePlaysVersion } from '../plays'
import { useIpc } from '../useIpc'

/** 'month' = bulan ini; angka = satu tahun penuh. Batasnya memakai waktu lokal. */
type Period = 'month' | number

function rangeOf(p: Period, now: Date): { from: number; to: number } {
  const y = now.getFullYear()
  const m = now.getMonth()
  return p === 'month'
    ? { from: new Date(y, m, 1).getTime(), to: new Date(y, m + 1, 1).getTime() }
    : { from: new Date(p, 0, 1).getTime(), to: new Date(p + 1, 0, 1).getTime() }
}

const hh = (h: number): string => String(h % 24).padStart(2, '0')

/** Rekap ala "Wrapped": lagu & artis yang paling sering diputar (docs/specs/rekap.md). */
export function RecapView(): React.JSX.Element {
  const version = useLibraryVersion() + usePlaysVersion()
  const now = new Date()
  const year = now.getFullYear()
  const [period, setPeriod] = useState<Period>(year)
  const { from, to } = rangeOf(period, now)
  const { data, error } = useIpc(
    () => window.api.invoke('recap:get', { from, to }),
    `recap:${from}:${to}`,
    version
  )
  if (error) return <p className="view error">{error}</p>

  const firstYear = data?.firstPlayedAt ? new Date(data.firstPlayedAt).getFullYear() : year
  const years = Array.from({ length: Math.max(1, year - firstYear + 1) }, (_, i) => year - i)
  if (typeof period === 'number' && !years.includes(period)) years.push(period)
  const label =
    period === 'month'
      ? now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
      : `Tahun ${period}`

  const tracks = (data?.topTracks ?? []).flatMap((t) => t.track ?? [])
  const source = { kind: 'library' as const, label: `Rekap ${label}` }
  const play = (t: TrackRow): void => playList(tracks, tracks.indexOf(t), source)
  const best = data?.topTracks[0]

  return (
    <section className="view view-scroll recap" aria-label="Rekap">
      <header className="view-head">
        <h1>Rekap</h1>
        <span className="muted">{label}</span>
      </header>
      <div className="theme-choice" role="group" aria-label="Periode">
        {(['month', ...years] as Period[]).map((p) => (
          <button
            key={p}
            className={p === period ? 'toggle on' : 'toggle'}
            aria-pressed={p === period}
            onClick={() => setPeriod(p)}
            data-period={p}
          >
            {p === 'month' ? 'Bulan ini' : p}
          </button>
        ))}
      </div>

      {data && !best && (
        <p className="empty muted">
          Belum ada catatan untuk periode ini. Putar lagu seperti biasa, nanti rekapnya terisi
          sendiri. Lagu dihitung setelah didengar 30 detik.
        </p>
      )}

      {data && best && (
        <>
          <div
            className="recap-hero"
            style={{ '--cover-hue': hueFromText(best.title, best.artist) } as CSSProperties}
          >
            <div className="recap-hero-text">
              <span className="kicker">Lagu teratasmu</span>
              <h2>{best.title}</h2>
              <p>
                {best.artist} · diputar {best.plays.toLocaleString('id-ID')} kali
              </p>
            </div>
            {best.track && (
              <button
                className="recap-play"
                onClick={() => play(best.track!)}
                disabled={best.track.status === 'missing'}
                aria-label={`Putar ${best.title}`}
              >
                <Play size={22} aria-hidden />
              </button>
            )}
          </div>

          <dl className="recap-stats">
            <Stat label="Waktu mendengarkan" value={formatTotal(data.listenedMs)} />
            <Stat label="Jumlah putar" value={plural(data.plays, 'kali')} />
            <Stat label="Lagu berbeda" value={plural(data.trackCount, 'lagu')} />
            {data.favoriteHour !== null && (
              <Stat
                label="Jam favorit"
                value={`${hh(data.favoriteHour)}.00–${hh(data.favoriteHour + 1)}.00`}
              />
            )}
          </dl>

          <div className="recap-lists">
            <div>
              <h2>Lagu teratas</h2>
              <ol className="recap-list" data-recap="tracks">
                {data.topTracks.map((t, i) => (
                  <li key={i}>
                    <button
                      className="recap-row"
                      disabled={!t.track || t.track.status === 'missing'}
                      onClick={() => t.track && play(t.track)}
                      title={t.track ? `Putar ${t.title}` : 'Lagu ini sudah tidak ada di pustaka'}
                    >
                      <span className="recap-rank">{i + 1}</span>
                      <Cover
                        albumId={t.track?.albumId ?? null}
                        coverKey={t.track?.coverKey ?? null}
                        size={40}
                        hue={hueFromText(t.title, t.artist)}
                      />
                      <span className="recap-text">
                        <strong>{t.title}</strong>
                        <span className="muted">{t.artist}</span>
                      </span>
                      <span className="muted">{t.plays.toLocaleString('id-ID')}×</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
            {data.topArtists.length > 0 && (
              <div>
                <h2>Artis teratas</h2>
                <ol className="recap-list" data-recap="artists">
                  {data.topArtists.map((a, i) => (
                    <li key={a.name}>
                      <button
                        className="recap-row"
                        disabled={a.artistId === null}
                        onClick={() =>
                          a.artistId !== null && navigate({ name: 'artist', id: a.artistId })
                        }
                      >
                        <span className="recap-rank">{i + 1}</span>
                        <span className="recap-text">
                          <strong>{a.name}</strong>
                          <span className="muted">{formatTotal(a.listenedMs)}</span>
                        </span>
                        <span className="muted">{a.plays.toLocaleString('id-ID')}×</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div>
      <dt className="muted small">{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
