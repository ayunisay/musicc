import { app, BrowserWindow, dialog, nativeTheme } from 'electron'
import type { DB } from '../db/connection'
import { AppError } from '../errors'
import type { LibraryScanner } from '../scanner/manager'
import { addFolder, listFolders, removeFolder } from '../services/library'
import { loadQueue, saveQueue } from '../services/queue'
import { getTheme, setTheme } from '../services/theme'
import { getLyrics } from '../services/lyrics'
import { readEmbeddedLyrics } from '../scanner/meta'
import { getAlbum, getArtist, listAlbums, listArtists } from '../services/albums'
import { getTracks, listTrackIds, listTracks } from '../services/tracks'
import { requireInt, requireRecord } from '../services/validate'
import { broadcast, handle } from './register'

const logFailure = (err: unknown): void => console.error('[scanner]', err)

export function registerIpcHandlers(db: DB, scanner: LibraryScanner): void {
  handle('app:ping', () => ({ pong: true, version: app.getVersion() }))

  handle('library:listFolders', () => listFolders(db))

  handle('library:addFolder', async () => {
    const win = BrowserWindow.getFocusedWindow()
    const options = { title: 'Pilih folder musik', properties: ['openDirectory' as const] }
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (res.canceled || res.filePaths.length === 0) return null
    const folder = addFolder(db, res.filePaths[0])
    scanner.addFolder(folder).catch(logFailure) // berjalan di latar; progres lewat event
    return folder
  })

  handle('library:removeFolder', async (req) => {
    const folderId = requireInt(requireRecord(req, 'req').folderId, 'folderId', 1)
    await scanner.removeFolder(folderId)
    const { removedTrackIds } = removeFolder(db, { folderId })
    if (removedTrackIds.length > 0) {
      broadcast('library:changed', {
        added: [],
        updated: [],
        missing: [],
        removed: removedTrackIds
      })
    }
  })

  handle('library:rescan', (req) => {
    const raw = requireRecord(req, 'req').folderId
    if (raw !== undefined) {
      const folderId = requireInt(raw, 'folderId', 1)
      if (!listFolders(db).some((f) => f.id === folderId)) {
        throw new AppError('NOT_FOUND', `Folder ${folderId} tidak ditemukan`)
      }
      scanner.scan(folderId).catch(logFailure)
    } else {
      scanner.scan().catch(logFailure)
    }
  })

  handle('tracks:list', (req) => listTracks(db, req))
  handle('tracks:getMany', (req) => getTracks(db, req))
  handle('tracks:ids', (req) => listTrackIds(db, req))

  handle('albums:list', (req) => listAlbums(db, req))
  handle('albums:get', (req) => getAlbum(db, req))
  handle('artists:list', () => listArtists(db))
  handle('artists:get', (req) => getArtist(db, req))

  handle('queue:load', () => loadQueue(db))
  handle('queue:save', (req) => saveQueue(db, req))

  handle('lyrics:get', (req) => getLyrics(db, req, readEmbeddedLyrics))

  handle('settings:getTheme', () => getTheme(db))
  handle('settings:setTheme', (req) => {
    const theme = setTheme(db, req)
    nativeTheme.themeSource = theme // prefers-color-scheme di renderer ikut berubah
    return theme
  })
}
