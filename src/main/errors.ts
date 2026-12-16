import type { ErrorCode } from '../shared/ipc-contract'

/** Error yang dilempar service; kode-nya diteruskan apa adanya ke renderer. */
export class AppError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.name = 'AppError'
    this.code = code
  }
}
