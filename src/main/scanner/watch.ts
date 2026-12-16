import { watch } from 'chokidar'
import { extname } from 'path'
import { AUDIO_EXTENSIONS } from './types'
import type { WatchFactory } from './manager'

/**
 * Pemantau folder berbasis chokidar. Hanya perubahan file audio dan folder yang relevan;
 * detailnya tidak penting karena setiap perubahan memicu pindai ulang folder (yang murah
 * berkat pengecekan size + mtime).
 */
export const chokidarWatch: WatchFactory = (path, onChange) => {
  const w = watch(path, {
    ignoreInitial: true,
    followSymlinks: false,
    ignored: (p, stats) =>
      /(^|[\\/])\./.test(p) ||
      (!!stats?.isFile() && !AUDIO_EXTENSIONS.has(extname(p).toLowerCase()))
  })
  w.on('all', onChange)
  w.on('error', (err) => console.error('[watch]', path, err))
  return { close: () => w.close() }
}
