import { app, BrowserWindow, dialog } from 'electron'
import type { DB } from '../db/connection'
import { AppError } from '../errors'
import { addFolder, listFolders, removeFolder } from '../services/library'
import { getTracks, listTracks } from '../services/tracks'
import { broadcast, handle } from './register'

export function registerIpcHandlers(db: DB): void {
  handle('app:ping', () => ({ pong: true, version: app.getVersion() }))

  handle('library:listFolders', () => listFolders(db))

  handle('library:addFolder', async () => {
    const win = BrowserWindow.getFocusedWindow()
    const options = { title: 'Pilih folder musik', properties: ['openDirectory' as const] }
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (res.canceled || res.filePaths.length === 0) return null
    return addFolder(db, res.filePaths[0])
  })

  handle('library:removeFolder', (req) => {
    const { removedTrackIds } = removeFolder(db, req)
    if (removedTrackIds.length > 0) {
      broadcast('library:changed', {
        added: [],
        updated: [],
        missing: [],
        removed: removedTrackIds
      })
    }
  })

  handle('library:rescan', () => {
    throw new AppError('NOT_IMPLEMENTED', 'Pemindai pustaka belum ada (tahap 0.4)')
  })

  handle('tracks:list', (req) => listTracks(db, req))
  handle('tracks:getMany', (req) => getTracks(db, req))
}
