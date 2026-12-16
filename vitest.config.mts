import { defineConfig } from 'vitest/config'

// `vitest run --mode bench` hanya menjalankan benchmark (lambat, tidak ikut `npm test`).
export default defineConfig(({ mode }) => ({
  test: {
    environment: 'node',
    include: mode === 'bench' ? ['tests/**/*.bench.test.ts'] : ['tests/**/*.test.ts'],
    exclude: mode === 'bench' ? [] : ['tests/**/*.bench.test.ts', '**/node_modules/**'],
    testTimeout: mode === 'bench' ? 600_000 : 10_000
  }
}))
