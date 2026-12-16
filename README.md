# Musicc

Pemutar musik offline — Electron + TypeScript + React + SQLite.

Rencana & status: [`docs/ROADMAP.md`](docs/ROADMAP.md) · spec per tahap: [`docs/specs/`](docs/specs/).

## Perintah

```bash
npm install          # juga mengunduh Electron & menyiapkan native deps (postinstall)
npm run dev          # jalankan app dengan HMR
npm test             # Vitest (Node biasa)
npm run typecheck    # main/preload/shared/tests + renderer
npm run lint
npm run check        # typecheck + lint + test — wajib hijau sebelum commit
npm run gen:library -- <folder> --count 5000   # buat pustaka MP3 dummy untuk uji
npm run bench:scan   # benchmark pemindai 5.000 lagu (tidak ikut npm test)
npm run build:win    # installer Windows
```

## Struktur

```
src/
  main/       proses utama — satu-satunya yang menyentuh file system & database
    db/       koneksi, runner migrasi, daftar migrasi
    ipc/      handler IPC (selalu mengembalikan Result, tidak pernah throw)
    services/ logika bisnis, tanpa import electron (bisa dites langsung)
    scanner/  pemindai pustaka + watcher (lihat docs/specs/M0-0.3-0.4-pemindai.md)
  preload/    mengekspos window.api (allowlist channel)
  renderer/   UI React
  shared/     kontrak IPC, tipe, normalize() — tanpa dependensi Node/Electron
scripts/      generator pustaka dummy
tests/
```

## Catatan teknis

- **Database** ada di `%APPDATA%/musicc/library.db` (WAL). Versi skema = `PRAGMA user_version`. Migrasi di `src/main/db/migrations.ts` tidak pernah diubah setelah di-commit — selalu tambah migrasi baru.
- **better-sqlite3 & ABI:** versi 13 memakai prebuild yang termuat di Node maupun Electron, jadi Vitest jalan dengan Node biasa tanpa rebuild. Kalau setelah upgrade muncul error `NODE_MODULE_VERSION`, jalankan Vitest lewat Electron (`ELECTRON_RUN_AS_NODE=1`).
- **Kontrak IPC** (`src/shared/ipc-contract.ts`): tambah channel di sana dulu (termasuk allowlist-nya), baru handler di `src/main/ipc/handlers.ts`. Typecheck akan gagal bila allowlist tidak sinkron.
