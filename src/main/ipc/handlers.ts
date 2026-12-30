import { existsSync } from 'fs'
import { app, BrowserWindow, dialog, nativeTheme, shell } from 'electron'
import type { DB } from '../db/connection'
import { AppError } from '../errors'
import type { LibraryScanner } from '../scanner/manager'
import { addFolder, folderPlaylistUsage, listFolders, removeFolder } from '../services/library'
import { loadQueue, saveQueue } from '../services/queue'
import { getTheme, getTrackColor, setTheme, setTrackColor } from '../services/theme'
import { getLyrics } from '../services/lyrics'
import { readEmbeddedLyrics } from '../scanner/meta'
import { getArtist, listArtists } from '../services/artists'
import { listFavoriteIds, listFavorites, setFavorites } from '../services/favorites'
import {
  getLoudness,
  getNormalize,
  listPendingLoudness,
  loudnessStats,
  saveLoudness,
  setNormalize
} from '../services/loudness'
import { checkForUpdates, getUpdateStatus, installUpdate } from '../updater'
import { getCloseToTray, parseTrayPlayback, setCloseToTray } from '../services/tray'
import { setTrayPlayback } from '../tray'
import {
  countDuplicates,
  forgetTrashed,
  ignoreDuplicates,
  listDuplicates,
  planTrash
} from '../services/duplicates'
import { getTrackPath, getTracks, listTrackIds, listTracks } from '../services/tracks'
import {
  addPlaylistTracks,
  createPlaylist,
  deletePlaylist,
  duplicatePlaylist,
  getPlaylist,
  listPlaylistTrackIds,
  listPlaylists,
  removePlaylistTracks,
  renamePlaylist,
  reorderPlaylist
} from '../services/playlists'
import { getRecap, startPlay, updatePlay } from '../services/plays'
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
    const { removedTrackIds, changedPlaylistIds } = removeFolder(db, { folderId })
    if (removedTrackIds.length > 0) {
      broadcast('library:changed', {
        added: [],
        updated: [],
        missing: [],
        removed: removedTrackIds
      })
    }
    for (const playlistId of changedPlaylistIds) broadcast('playlist:changed', { playlistId })
    broadcast('favorites:changed', {}) // lagu folder itu ikut hilang dari favorit (cascade)
  })

  handle('library:folderPlaylistUsage', (req) => folderPlaylistUsage(db, req))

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
  handle('tracks:reveal', (req) => {
    const path = getTrackPath(db, req)
    if (!existsSync(path)) throw new AppError('NOT_FOUND', 'File lagu tidak ditemukan di disk')
    shell.showItemInFolder(path)
  })

  handle('artists:list', () => listArtists(db))
  handle('artists:get', (req) => getArtist(db, req))

  handle('queue:load', () => loadQueue(db))
  handle('queue:save', (req) => saveQueue(db, req))

  handle('lyrics:get', (req) => getLyrics(db, req, readEmbeddedLyrics))

  handle('playlist:list', () => listPlaylists(db))
  handle('playlist:get', (req) => getPlaylist(db, req))
  handle('playlist:ids', (req) => listPlaylistTrackIds(db, req))
  handle('playlist:create', (req) => {
    const playlist = createPlaylist(db, req)
    broadcast('playlist:changed', { playlistId: playlist.id })
    return playlist
  })
  handle('playlist:rename', (req) => {
    const playlist = renamePlaylist(db, req)
    broadcast('playlist:changed', { playlistId: playlist.id })
    return playlist
  })
  handle('playlist:delete', (req) => {
    deletePlaylist(db, req)
    broadcast('playlist:changed', { playlistId: req.playlistId, deleted: true })
  })
  handle('playlist:duplicate', (req) => {
    const playlist = duplicatePlaylist(db, req)
    broadcast('playlist:changed', { playlistId: playlist.id })
    return playlist
  })
  handle('playlist:addTracks', (req) => {
    const res = addPlaylistTracks(db, req)
    if (res.added > 0) broadcast('playlist:changed', { playlistId: req.playlistId })
    return res
  })
  handle('playlist:removeTracks', (req) => {
    removePlaylistTracks(db, req)
    broadcast('playlist:changed', { playlistId: req.playlistId })
  })
  handle('playlist:reorder', (req) => {
    reorderPlaylist(db, req)
    broadcast('playlist:changed', { playlistId: req.playlistId })
  })

  handle('favorites:ids', (req) => listFavoriteIds(db, req))
  handle('favorites:list', () => listFavorites(db))
  handle('favorites:set', (req) => {
    const res = setFavorites(db, req)
    if (res.changed > 0) broadcast('favorites:changed', {})
    return res
  })

  handle('loudness:pending', (req) => listPendingLoudness(db, req))
  handle('loudness:save', (req) => saveLoudness(db, req))
  handle('loudness:get', (req) => getLoudness(db, req))
  handle('loudness:stats', () => loudnessStats(db))

  handle('plays:start', (req) => startPlay(db, req))
  handle('plays:update', (req) => updatePlay(db, req))
  handle('recap:get', (req) => getRecap(db, req))

  handle('update:status', () => getUpdateStatus())
  handle('update:check', () => checkForUpdates())
  handle('update:install', () => installUpdate())

  handle('settings:getTheme', () => getTheme(db))
  handle('settings:setTheme', (req) => {
    const theme = setTheme(db, req)
    nativeTheme.themeSource = theme // prefers-color-scheme di renderer ikut berubah
    return theme
  })
  handle('settings:getNormalize', () => getNormalize(db))
  handle('settings:setNormalize', (req) => setNormalize(db, req))
  handle('settings:getTrackColor', () => getTrackColor(db))
  handle('settings:setTrackColor', (req) => setTrackColor(db, req))
  handle('settings:getCloseToTray', () => getCloseToTray(db))
  handle('settings:setCloseToTray', (req) => setCloseToTray(db, req))
  handle('tray:setPlayback', (req) => setTrayPlayback(parseTrayPlayback(req)))

  handle('duplicates:list', () => listDuplicates(db))
  handle('duplicates:count', () => countDuplicates(db))
  handle('duplicates:ignore', (req) => ignoreDuplicates(db, req))
  handle('duplicates:trash', async (req) => {
    const plan = planTrash(db, req)
    // File dulu: kalau gagal dibuang, pustaka tidak diubah.
    if (existsSync(plan.path)) {
      try {
        await shell.trashItem(plan.path)
      } catch (err) {
        throw new AppError(
          'IO_ERROR',
          `File tidak bisa dipindah ke Recycle Bin: ${err instanceof Error ? err.message : String(err)}`
        )
      }
    }
    const { changedPlaylistIds, favoritesChanged } = forgetTrashed(db, plan)
    broadcast('library:changed', { added: [], updated: [], missing: [], removed: [plan.trackId] })
    for (const playlistId of changedPlaylistIds) broadcast('playlist:changed', { playlistId })
    if (favoritesChanged) broadcast('favorites:changed', {})
  })
}
