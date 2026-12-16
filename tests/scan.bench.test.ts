// Benchmark pemindai — tidak ikut `npm test`. Jalankan: npm run bench:scan
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { monitorEventLoopDelay } from 'perf_hooks'
import { afterAll, expect, it } from 'vitest'
import { generateLibrary } from '../scripts/gen-library'
import { fingerprintFile } from '../src/main/scanner/fingerprint'
import { readMeta } from '../src/main/scanner/meta'
import { scanFolder } from '../src/main/scanner/scan'
import { addFolder } from '../src/main/services/library'
import { memoryDb } from './helpers'

const COUNT = 5000
const root = mkdtempSync(join(tmpdir(), 'musicc-bench-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

it(`memindai ${COUNT} lagu`, async () => {
  const t0 = performance.now()
  const summary = generateLibrary({ outDir: root, count: COUNT, seed: 42 })
  const genMs = performance.now() - t0

  const db = memoryDb()
  const folder = addFolder(db, root, 1)
  const deps = {
    readMeta,
    fingerprint: fingerprintFile,
    fileExists: async () => false,
    now: Date.now
  }

  const lag = monitorEventLoopDelay({ resolution: 10 })
  lag.enable()
  const t1 = performance.now()
  const first = await scanFolder(db, folder, deps)
  const firstMs = performance.now() - t1
  lag.disable()

  const t2 = performance.now()
  const second = await scanFolder(db, folder, deps)
  const secondMs = performance.now() - t2

  console.table({
    'generate (ms)': Math.round(genMs),
    file: summary.files,
    'pindai awal (ms)': Math.round(firstMs),
    'pindai ulang tanpa perubahan (ms)': Math.round(secondMs),
    'event loop lag maks (ms)': Math.round(lag.max / 1e6),
    'event loop lag p99 (ms)': Math.round(lag.percentile(99) / 1e6)
  })

  expect(first.added).toHaveLength(summary.files)
  expect(second.unchanged).toBe(summary.files)
})
