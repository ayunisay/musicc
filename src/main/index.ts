import { app, shell, BrowserWindow, dialog, nativeTheme } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { openDatabase, type DB } from './db/connection'
import { broadcast } from './ipc/register'
import { registerIpcHandlers } from './ipc/handlers'
import { handleMediaProtocol, registerMediaScheme } from './media/protocol'
import { LibraryScanner } from './scanner/manager'
import { chokidarWatch } from './scanner/watch'
import { fsCoverStore, readFolderImage, resetNoCover, updateCovers } from './covers/covers'
import { makeThumb } from './covers/native'
import { readPicture } from './scanner/meta'
import { getTheme } from './services/theme'
import { tidyExistingTitles } from './services/tidyTitles'
import { startUpdater } from './updater'
import { createTray, destroyTray, hasTray, refreshThumbar, showTrayHint, showWindow } from './tray'
import { getCloseToTray, takeTrayHint } from './services/tray'

// Satu app saja per folder data: dua app yang menulis DB yang sama bisa saling bentrok.
// Membuka Musicc lagi saat sudah terbuka → jendela yang ada dimunculkan.
const primary = app.requestSingleInstanceLock()
if (!primary) app.quit()

// Harus sebelum app ready.
registerMediaScheme()

let db: DB | null = null
let scanner: LibraryScanner | null = null
let mainWindow: BrowserWindow | null = null

// true setelah Musicc benar-benar mau keluar (menu tray "Keluar", pasang update, logout Windows):
// tombol X tidak lagi menyembunyikan jendela ke tray.
let appQuitting = false
app.on('before-quit', () => {
  appQuitting = true
})

app.on('second-instance', () => showWindow())

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 720,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    title: 'Musicc',
    // Windows/Linux: ikon jendela + taskbar (juga saat dev). macOS memakai ikon dari bundle app.
    ...(process.platform !== 'darwin' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Supaya AudioContext bisa dinyalakan saat app dibuka (perangkat audio Windows butuh ±1,5 dtk
      // untuk siap); tanpa ini suara pertama baru keluar lama setelah tombol putar ditekan.
      autoplayPolicy: 'no-user-gesture-required',
      // Tetap jalan penuh saat jendela tertutup / di-minimize. Tanpa ini Chromium memperlambat timer
      // di halaman tersembunyi, dan analisis loudness (normalisasi volume) nyaris berhenti
      // (terlihat di 1.0.2: lagu baru selesai dianalisis hanya saat jendela Musicc di depan).
      backgroundThrottling: false
    }
  })

  const win = mainWindow
  win.on('ready-to-show', () => win.show())
  win.on('show', () => refreshThumbar())
  // Tombol X → sembunyikan ke tray (musik tetap jalan), kecuali dimatikan di Pengaturan.
  win.on('close', (event) => {
    if (appQuitting || !db || !hasTray() || !getCloseToTray(db)) return
    event.preventDefault()
    win.hide()
    if (takeTrayHint(db)) showTrayHint()
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  if (!primary) return
  electronApp.setAppUserModelId('com.musicc.app')

  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  try {
    db = openDatabase(join(app.getPath('userData'), 'library.db'))
  } catch (err) {
    dialog.showErrorBox('Musicc gagal dibuka', err instanceof Error ? err.message : String(err))
    app.quit()
    return
  }

  const database = db
  // Sebelum jendela dibuat, supaya tidak berkedip tema yang salah saat dibuka.
  nativeTheme.themeSource = getTheme(database)
  // Rapikan judul lagu lama (hasil scan sebelum aturan judul ada / berubah); sekali per versi.
  try {
    const tidied = tidyExistingTitles(database)
    if (tidied.length > 0) console.log(`[titles] ${tidied.length} judul dirapikan`)
  } catch (err) {
    console.error('[titles]', err)
  }
  const coversDir = join(app.getPath('userData'), 'covers')
  const coverDeps = { readPicture, readFolderImage, makeThumb, store: fsCoverStore(coversDir) }
  handleMediaProtocol(database, coversDir)
  scanner = new LibraryScanner(database, {
    emit: broadcast,
    watch: chokidarWatch,
    afterScan: async (result, isCancelled) => {
      resetNoCover(database, [...result.added, ...result.updated])
      const { changed } = await updateCovers(database, coverDeps, { isCancelled })
      if (changed.length > 0) broadcast('library:coversChanged', { albumIds: changed })
    }
  })
  registerIpcHandlers(db, scanner)
  createWindow()
  createTray({
    iconPath: icon,
    window: () => mainWindow,
    command: (action) => broadcast('player:command', { action }),
    quit: () => app.quit()
  })
  nativeTheme.on('updated', () => refreshThumbar())
  startUpdater((s) => broadcast('update:status', s))
  // Pindai ulang semua folder saat start (cepat bila tidak ada perubahan) + mulai memantau.
  scanner.start().catch((err) => console.error('[scanner]', err))

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

let quitting = false
app.on('will-quit', (event) => {
  if (quitting) return
  // Tutup watcher dulu, baru DB, supaya tidak ada pemindaian yang menulis ke DB tertutup.
  event.preventDefault()
  quitting = true
  const s = scanner
  scanner = null
  Promise.resolve(s?.dispose())
    .catch((err) => console.error('[scanner] dispose', err))
    .finally(() => {
      destroyTray()
      db?.close()
      db = null
      // Ditunda satu giliran: kalau dipanggil langsung (masih di dalam proses will-quit yang dibatalkan),
      // Electron mengabaikannya dan app tidak pernah keluar. Terlihat saat keluar lewat app.quit()
      // dengan jendela masih ada, mis. menu tray "Keluar"; lewat tombol X tidak kena.
      setTimeout(() => app.quit(), 0)
    })
})
