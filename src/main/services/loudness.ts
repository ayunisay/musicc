import type { DB } from '../db/connection'
import { AppError } from '../errors'
import { LOUDNESS_VERSION } from '../../shared/loudness'
import type { LoudnessInfo, LoudnessPending, LoudnessStats } from '../../shared/types'
import { getSetting, setSetting } from './settings'
import { requireInt, requireRecord } from './validate'

// Normalisasi volume (di luar roadmap) — rasional: docs/specs/normalisasi-volume.md
// Analisis jalan di renderer (decodeAudioData + worker); main hanya menyimpan hasilnya.

const MAX_PENDING = 100
const NORMALIZE_KEY = 'normalizeVolume'

/** Lagu yang perlu dianalisis: status ok, belum pernah / versi algoritma lama. */
export function listPendingLoudness(db: DB, input: unknown): LoudnessPending[] {
  const limit = requireInt(requireRecord(input, 'req').limit, 'limit', 1, MAX_PENDING)
  return db
    .prepare(
      `SELECT id, fingerprint, duration_ms AS durationMs FROM tracks
       WHERE status = 'ok' AND (loudness_ver IS NULL OR loudness_ver <> ?)
       ORDER BY id LIMIT ?`
    )
    .all(LOUDNESS_VERSION, limit) as LoudnessPending[]
}

const optionalNumber = (v: unknown, name: string, min: number, max: number): number | null => {
  if (v === null) return null
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    throw new AppError('INVALID_INPUT', `${name} harus angka ${min}..${max} atau null`)
  }
  return v
}

/**
 * Simpan hasil analisis. `lufs: null` = gagal didekode atau hening: ditandai selesai untuk versi
 * ini supaya tidak dicoba ulang setiap app dibuka. Hanya disimpan bila fingerprint masih sama;
 * file yang berubah selama dianalisis → `saved: false` (nanti dianalisis lagi).
 */
export function saveLoudness(db: DB, input: unknown): { saved: boolean } {
  const r = requireRecord(input, 'req')
  const trackId = requireInt(r.trackId, 'trackId', 1)
  if (typeof r.fingerprint !== 'string') {
    throw new AppError('INVALID_INPUT', 'fingerprint harus berupa teks')
  }
  const lufs = optionalNumber(r.lufs, 'lufs', -200, 20)
  const peak = optionalNumber(r.peak, 'peak', 0, 100)
  const { changes } = db
    .prepare(
      `UPDATE tracks SET loudness_lufs = ?, loudness_peak = ?, loudness_ver = ?
       WHERE id = ? AND fingerprint = ?`
    )
    .run(lufs, lufs === null ? null : peak, LOUDNESS_VERSION, trackId, r.fingerprint)
  return { saved: changes > 0 }
}

/** Hasil analisis satu lagu; belum / gagal dianalisis atau versi lama → semua null. */
export function getLoudness(db: DB, input: unknown): LoudnessInfo {
  const trackId = requireInt(requireRecord(input, 'req').trackId, 'trackId', 1)
  const row = db
    .prepare(
      `SELECT loudness_lufs AS lufs, loudness_peak AS peak FROM tracks
       WHERE id = ? AND loudness_ver = ?`
    )
    .get(trackId, LOUDNESS_VERSION) as LoudnessInfo | undefined
  return row ?? { lufs: null, peak: null }
}

/** Untuk Pengaturan: berapa lagu (status ok) yang sudah selesai dianalisis. */
export function loudnessStats(db: DB): LoudnessStats {
  return db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(loudness_ver = @v), 0) AS done,
              COALESCE(SUM(loudness_ver = @v AND loudness_lufs IS NULL), 0) AS failed
       FROM tracks WHERE status = 'ok'`
    )
    .get({ v: LOUDNESS_VERSION }) as LoudnessStats
}

/** Bawaan aktif. */
export function getNormalize(db: DB): boolean {
  return getSetting(db, NORMALIZE_KEY) !== false
}

export function setNormalize(db: DB, input: unknown): boolean {
  const enabled = requireRecord(input, 'req').enabled
  if (typeof enabled !== 'boolean') throw new AppError('INVALID_INPUT', 'enabled harus boolean')
  setSetting(db, NORMALIZE_KEY, enabled)
  return enabled
}
