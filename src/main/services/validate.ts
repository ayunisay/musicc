import { AppError } from '../errors'

// Input dari renderer dianggap tidak tepercaya: selalu divalidasi di main.

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function requireRecord(v: unknown, name: string): Record<string, unknown> {
  if (!isRecord(v)) throw new AppError('INVALID_INPUT', `${name} harus berupa objek`)
  return v
}

export function requireInt(
  v: unknown,
  name: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER
): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new AppError('INVALID_INPUT', `${name} harus bilangan bulat ${min}..${max}`)
  }
  return v
}

export function requireOneOf<T extends string>(v: unknown, name: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    throw new AppError('INVALID_INPUT', `${name} harus salah satu dari: ${allowed.join(', ')}`)
  }
  return v as T
}
