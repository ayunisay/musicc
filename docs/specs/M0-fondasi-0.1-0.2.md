# Spec M0 — Tahap 0.1 (Kerangka) & 0.2 (Database)

**Status: 0.1 & 0.2 SELESAI (2026-12-16).** Implementasi = sumber kebenaran; potongan kode di bawah adalah rancangan awal.

Status klaim: ✅ = terverifikasi (sumber disebut) · ⚠️ = dari ingatan, **agent wajib cek docs resmi sebelum dipakai**.

Versi acuan (✅ `npm view`, 2026-12-16): electron 45.7.0 · electron-vite 6.0.0 · better-sqlite3 13.2.0 · Node lokal v22.22.0.

---

## 0.1 — Kerangka project

### Struktur folder

```
musicc/
  docs/
  scripts/                    # tooling (generator dummy di 0.3)
  src/
    main/                     # proses utama — satu-satunya yang menyentuh FS & DB
      index.ts                # bootstrap: buat window, buka DB, daftarkan IPC
      db/
        connection.ts
        migrate.ts
        migrations.ts         # array migrasi (TS, bukan file .sql — hindari urusan bundling aset)
      ipc/
        register.ts           # helper handle() bertipe
        handlers/             # satu file per domain: app.ts, library.ts, tracks.ts
      services/               # logika bisnis, tanpa import electron (supaya mudah dites)
    preload/
      index.ts                # contextBridge.exposeInMainWorld('api', ...)
    renderer/                 # React app
      src/
    shared/                   # dipakai main + preload + renderer; TANPA dependensi Node/Electron
      ipc-contract.ts
      types.ts
      normalize.ts
  tests/                      # atau *.test.ts berdampingan dengan kode
```

### Ketentuan

- Scaffold pakai template React + TS dari electron-vite ⚠️ (cek perintah create di docs electron-vite).
- `BrowserWindow`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` ⚠️ (preload sandboxed hanya boleh import `electron` terbatas — cukup untuk contextBridge + ipcRenderer).
- `better-sqlite3` **hanya diimpor di `src/main/`**. Renderer tidak pernah menyentuh DB langsung.
- Folder `services/` tidak mengimpor `electron`, supaya bisa dites di Vitest biasa.
- Script npm wajib: `dev`, `build`, `test`, `typecheck`, `lint`.

### Risiko yang harus diselesaikan di 0.1

**Native module ABI — ternyata bukan masalah (koreksi 2026-12-16).** Dugaan awal: binary `better-sqlite3` harus di-rebuild per ABI Electron sehingga Vitest (Node biasa) tidak bisa memuatnya. ✅ Faktanya, `better-sqlite3` 13.2.0 menyertakan satu prebuild per platform (`prebuilds/win32-x64.node`) yang termuat di Node 22.22 **dan** Electron 44.12 — diuji langsung, termasuk `CREATE VIRTUAL TABLE ... USING fts5`. Vitest berjalan dengan Node biasa. Kalau suatu saat upgrade `better-sqlite3` memunculkan error `NODE_MODULE_VERSION`, baru pertimbangkan `ELECTRON_RUN_AS_NODE=1` untuk Vitest.

### Kontrak IPC

Pola: request/response lewat `ipcRenderer.invoke` / `ipcMain.handle`; event main → renderer lewat `webContents.send` / `ipcRenderer.on`.

Error yang dilempar dari handler kehilangan struktur saat melewati IPC ⚠️, jadi **semua handler mengembalikan envelope**, tidak pernah throw ke renderer:

```ts
// src/shared/ipc-contract.ts
export type Result<T> =
  { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } }

export type ErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'IO_ERROR'
  | 'DB_ERROR'
  | 'CANCELLED'
  | 'NOT_IMPLEMENTED'
  | 'INTERNAL'

// Request/response. Nama channel: 'domain:aksi'.
export interface InvokeContract {
  'app:ping': { req: void; res: { pong: true; version: string } }

  'library:listFolders': { req: void; res: LibraryFolder[] }
  'library:addFolder': { req: void; res: LibraryFolder | null } // main membuka dialog; null = dibatalkan
  'library:removeFolder': { req: { folderId: number }; res: void }
  'library:rescan': { req: { folderId?: number }; res: void } // async; progres via event

  'tracks:list': { req: TrackListQuery; res: { items: TrackRow[]; total: number } }
  'tracks:getMany': { req: { ids: number[] }; res: TrackRow[] }
}

// Event main → renderer.
export interface EventContract {
  'library:scanProgress': {
    folderId: number
    scanned: number
    total: number | null
    phase: 'walking' | 'reading' | 'done'
  }
  'library:changed': { added: number[]; updated: number[]; missing: number[]; removed: number[] }
}

// Dipesan untuk milestone berikutnya; JANGAN dipakai untuk hal lain:
// 'search:*' (M1), 'playlist:*' (M2), 'eq:*' / 'settings:*' (M3)
```

Tipe data bersama:

```ts
// src/shared/types.ts
export type TrackStatus = 'ok' | 'missing' | 'error'

export interface LibraryFolder {
  id: number
  path: string
  addedAt: number
  lastScannedAt: number | null
}

export interface TrackRow {
  id: number
  title: string
  artistId: number
  artistName: string
  albumId: number | null
  albumTitle: string | null
  genre: string | null
  trackNo: number | null
  discNo: number | null
  year: number | null
  durationMs: number | null
  fileName: string
  status: TrackStatus
}

export interface TrackListQuery {
  offset: number // >= 0
  limit: number // 1..500
  sort: 'title' | 'artist' | 'album' | 'addedAt' | 'duration'
  dir: 'asc' | 'desc'
  status?: TrackStatus // default: semua
}
```

Waktu selalu **unix epoch milidetik** (`number`).

Preload mengekspos API bertipe tunggal:

```ts
window.api.invoke<K extends keyof InvokeContract>(ch: K, req: InvokeContract[K]['req']): Promise<Result<InvokeContract[K]['res']>>
window.api.on<K extends keyof EventContract>(ch: K, cb: (p: EventContract[K]) => void): () => void  // mengembalikan unsubscribe
```

Preload **menolak channel yang tidak ada di kontrak** (allowlist), bukan meneruskan string apa pun.

Audio tidak lewat IPC. URL file untuk renderer (diimplementasi di 0.5, kontraknya dikunci sekarang): `musicc-media://track/<trackId>` — main me-resolve ID ke path, renderer tidak pernah tahu path asli.

### DoD 0.1

- [x] `npm run dev` membuka window; renderer menampilkan hasil `app:ping`.
- [x] Memanggil channel di luar kontrak gagal di **typecheck** dan ditolak di runtime.
- [x] `npm test`, `npm run typecheck`, `npm run lint` hijau.
- [x] Masalah ABI `better-sqlite3` diselesaikan dan caranya ditulis di `README.md`.

---

## 0.2 — Database & migrasi

### Koneksi

- Lokasi: `app.getPath('userData')/library.db` ⚠️.
- Pragma setiap kali koneksi dibuka: `journal_mode = WAL`, `foreign_keys = ON`, `synchronous = NORMAL`.
- Satu koneksi di proses main. (Worker scanner di 0.4 membuka koneksinya sendiri — WAL mengizinkan satu writer + banyak reader.)

### Runner migrasi

- Versi skema disimpan di `PRAGMA user_version` ⚠️.
- `migrations.ts` = array `{ version: number; name: string; up: string }`, urut naik, versi mulai 1.
- Tiap migrasi dijalankan dalam **satu transaksi** bersama update `user_version`. Gagal → rollback, app menolak start dengan pesan jelas.
- DB dengan `user_version` lebih tinggi dari migrasi yang dikenal (downgrade app) → tolak start, jangan sentuh DB.

### Normalisasi teks (`src/shared/normalize.ts`)

Dipakai untuk kolom `*_norm` sekarang dan indeks FTS di M1. Harus deterministik dan sama di semua tempat.

```
normalize(s):
  1. Unicode NFKD
  2. hapus semua combining mark (\p{M})
  3. lowercase
  4. ganti tanda baca/simbol (\p{P}, \p{S}) dengan spasi
  5. ringkas whitespace berulang jadi satu spasi, trim
```

Contoh wajib di tes: `"Beyoncé"` → `"beyonce"` · `"  AC/DC "` → `"ac dc"` · `"Sigur Rós – Hoppípolla"` → `"sigur ros hoppipolla"` · `""` → `""`.

### Migrasi 1 — skema awal

```sql
CREATE TABLE library_folders (
  id              INTEGER PRIMARY KEY,
  path            TEXT    NOT NULL UNIQUE,
  added_at        INTEGER NOT NULL,
  last_scanned_at INTEGER
);

CREATE TABLE artists (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL,
  name_norm TEXT NOT NULL UNIQUE
);
-- Baris sentinel: semua lagu/album tanpa artis menunjuk ke sini.
INSERT INTO artists (id, name, name_norm) VALUES (1, 'Unknown Artist', '');

CREATE TABLE albums (
  id              INTEGER PRIMARY KEY,
  title           TEXT    NOT NULL,
  title_norm      TEXT    NOT NULL,
  album_artist_id INTEGER NOT NULL DEFAULT 1 REFERENCES artists(id),
  year            INTEGER,
  cover_path      TEXT,              -- cache cover hasil ekstraksi (diisi di 0.4)
  UNIQUE (title_norm, album_artist_id)
);

CREATE TABLE tracks (
  id            INTEGER PRIMARY KEY,
  fingerprint   TEXT    NOT NULL,    -- algoritma ditentukan di 0.4
  folder_id     INTEGER NOT NULL REFERENCES library_folders(id) ON DELETE CASCADE,
  path          TEXT    NOT NULL UNIQUE,
  file_name     TEXT    NOT NULL,
  file_size     INTEGER NOT NULL,
  file_mtime    INTEGER NOT NULL,
  title         TEXT    NOT NULL,    -- fallback: nama file tanpa ekstensi
  artist_id     INTEGER NOT NULL DEFAULT 1 REFERENCES artists(id),
  album_id      INTEGER REFERENCES albums(id) ON DELETE SET NULL,
  genre         TEXT,
  track_no      INTEGER,
  disc_no       INTEGER,
  year          INTEGER,
  duration_ms   INTEGER,
  codec         TEXT,
  sample_rate   INTEGER,
  bitrate       INTEGER,
  status        TEXT    NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'missing', 'error')),
  missing_since INTEGER,
  added_at      INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE INDEX idx_tracks_fingerprint ON tracks(fingerprint);
CREATE INDEX idx_tracks_folder      ON tracks(folder_id);
CREATE INDEX idx_tracks_artist      ON tracks(artist_id);
CREATE INDEX idx_tracks_album       ON tracks(album_id, disc_no, track_no);
CREATE INDEX idx_tracks_status      ON tracks(status);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL                -- JSON
);
```

### Alasan desain (untuk agent berikutnya)

- **Artis sentinel `id = 1`, bukan NULL.** `UNIQUE (title_norm, album_artist_id)` tidak akan mencegah duplikat kalau `album_artist_id` boleh NULL, karena SQLite menganggap setiap NULL berbeda ⚠️. Sentinel juga membuat semua JOIN ke artis selalu berhasil.
- **`fingerprint` tidak UNIQUE.** File salinan yang identik memang punya fingerprint sama. Pencocokan "file dipindah" (0.4) = lagu berstatus `missing` dengan fingerprint sama dan path baru yang belum ada di DB.
- **`path` UNIQUE meski lagu `missing`.** Path lama tetap tercatat sampai lagu dicocokkan ulang atau dihapus. Kalau file baru muncul di path yang sama tetapi fingerprint-nya beda, 0.4 yang memutuskan (perlakukan sebagai lagu baru, yang lama tetap `missing`).
- **Hapus folder pustaka = hapus lagu-lagunya (CASCADE).** Ini disengaja. Konsekuensinya, di M2 entri playlist untuk lagu itu ikut terhapus (`playlist_tracks.track_id ... ON DELETE CASCADE`). UI wajib menampilkan konfirmasi yang menyebut jumlah lagu yang terdampak.
- **Satu artis per lagu (v1).** "feat." dan multi-artis belum didukung; nama artis disimpan apa adanya dari tag.
- **Belum ada tabel FTS.** Dibuat di migrasi M1 (tahap 1.1). Di 0.2 cukup dibuktikan bahwa FTS5 tersedia.

### DoD 0.2

- [x] DB baru → setelah migrasi `user_version = 1`, semua tabel ada, artis sentinel ada.
- [x] Menjalankan migrasi dua kali → tidak ada perubahan, tidak error.
- [x] Migrasi yang gagal di tengah → rollback penuh, `user_version` tidak berubah (tes dengan migrasi palsu yang rusak).
- [x] DB dengan `user_version` lebih tinggi → app menolak start.
- [x] `foreign_keys` aktif: insert `tracks` dengan `folder_id` fiktif ditolak.
- [x] Tes membuat `CREATE VIRTUAL TABLE t USING fts5(x)` di DB in-memory berhasil (FTS5 ✅ ada di build bawaan menurut [docs/compilation.md](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/compilation.md); tes ini memastikannya di runtime Electron).
- [x] `normalize()` lolos semua contoh wajib di atas.
- [x] Handler `tracks:list` dan `tracks:getMany` jalan di atas DB kosong (mengembalikan `items: []`, `total: 0`) dan memvalidasi `limit`/`offset`.

---

## Siapa mengerjakan apa

0.1 → 0.2 dikerjakan **berurutan oleh satu agent** (0.2 bergantung pada kerangka 0.1, dan agent ini menjadi pemilik migrasi untuk M0).
