import { readdir, stat } from 'fs/promises'
import { extname, join } from 'path'
import { AUDIO_EXTENSIONS, type FileEntry } from './types'

export interface WalkResult {
  files: FileEntry[]
  unreadableDirs: string[]
  /** false bila folder akar tidak bisa dibaca sama sekali (mis. drive dicabut). */
  rootReadable: boolean
}

/**
 * Menelusuri folder secara rekursif dan mengumpulkan file audio.
 * Symlink dan entri tersembunyi (diawali '.') dilewati supaya tidak terjadi loop.
 */
export async function walkAudioFiles(root: string): Promise<WalkResult> {
  const files: FileEntry[] = []
  const unreadableDirs: string[] = []
  let rootReadable = true

  async function visit(dir: string, isRoot: boolean): Promise<void> {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      if (isRoot) rootReadable = false
      else unreadableDirs.push(dir)
      return
    }

    for (const e of entries) {
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue
      const full = join(dir, e.name)
      if (e.isDirectory()) {
        await visit(full, false)
      } else if (e.isFile() && AUDIO_EXTENSIONS.has(extname(e.name).toLowerCase())) {
        try {
          const s = await stat(full)
          files.push({ path: full, size: s.size, mtimeMs: Math.floor(s.mtimeMs) })
        } catch {
          // File hilang di tengah penelusuran: anggap tidak ada.
        }
      }
    }
  }

  await visit(root, true)
  return { files, unreadableDirs, rootReadable }
}
