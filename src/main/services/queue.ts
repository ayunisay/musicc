import type { DB } from '../db/connection'
import { parseQueueSnapshot, type QueueSnapshot } from '../../shared/queue'
import { AppError } from '../errors'
import { getSetting, setSetting } from './settings'

const KEY = 'queue'

export function loadQueue(db: DB): QueueSnapshot | null {
  return parseQueueSnapshot(getSetting(db, KEY))
}

export function saveQueue(db: DB, input: unknown): void {
  const snap = parseQueueSnapshot(input)
  if (!snap) throw new AppError('INVALID_INPUT', 'Snapshot antrean tidak valid')
  setSetting(db, KEY, snap)
}
