import { protocol } from 'electron'
import type { DB } from '../db/connection'
import { MEDIA_SCHEME } from '../../shared/media'
import { serveMedia } from './serve'

/** WAJIB dipanggil sebelum event `ready` (aturan Electron untuk scheme privileged). */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true, // streaming + range untuk <audio>
        corsEnabled: true // supaya Web Audio tidak membisukan media lintas-origin
      }
    }
  ])
}

/** Dipanggil setelah `ready` dan setelah DB terbuka. */
export function handleMediaProtocol(db: DB, coversDir: string): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    try {
      return await serveMedia(db, coversDir, request)
    } catch (err) {
      console.error('[media]', request.url, err)
      return new Response('Kesalahan internal', { status: 500 })
    }
  })
}
