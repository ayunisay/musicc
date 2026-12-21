# M4 — Rilis (installer Windows + pembaruan otomatis) — rencana & catatan

**Status: SELESAI (2026-12-21).** Installer terpasang di laptop pengguna; rilis `v1.0.0` terbit di GitHub.

## Keputusan (pengguna, 2026-12-21)

| Hal                | Keputusan                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Pembaruan otomatis | Lewat **GitHub Releases** repo `ayunisay/musicc` (`electron-updater`)                                         |
| Installer          | NSIS **sekali klik**, per user, tanpa admin → `%LOCALAPPDATA%\Programs\musicc`; shortcut Desktop + Start Menu |
| Shortcut lama      | Shortcut dev (menjalankan `electron.exe .` dari folder project) dihapus setelah app terpasang                 |
| Platform           | Windows x64 saja; konfigurasi Mac/Linux bawaan template dibuang                                               |
| Data               | Tetap di `%APPDATA%\musicc` (nama paket `musicc`), sama dengan versi dev; tidak dihapus saat uninstall        |

## Yang dibuat

- `electron-builder.yml`: target `nsis` x64, `oneClick`, `publish: github`, keluaran ke `dist/`.
  Dipangkas: bahasa Chromium (cuma `en-US` + `id`) dan berkas `better-sqlite3` yang tidak dipakai
  (source SQLite, file jadi Mac/Linux/ARM). Installer 131 MB → **114 MB**; sisanya inti Electron
  (`musicc.exe` sendiri 237 MB sebelum dikompres).
- `src/main/updater.ts`: cek 10 detik setelah dibuka lalu tiap 6 jam, unduh di latar, pasang saat app
  ditutup atau lewat "Mulai ulang & perbarui". Mati saat dev (`app.isPackaged`). IPC `update:status`,
  `update:check`, `update:install`, event `update:status`.
- Pengaturan → bagian **Pembaruan** (versi, status, tombol). Toast saat versi baru selesai diunduh.
- **Satu app per folder data** (`requestSingleInstanceLock`): membuka Musicc lagi memunculkan jendela
  yang sudah ada, supaya dua app tidak menulis DB yang sama.
- `lucide-react` pindah ke devDependencies (sudah dibundel Vite, tidak perlu ikut installer).
- `postinstall` tinggal `install-electron`. `electron-builder install-app-deps` dibuang: ia mencoba
  meng-compile `better-sqlite3` dari source dan gagal tanpa Python, padahal `better-sqlite3` 13 sudah
  membawa file jadi (N-API) yang jalan di Node maupun Electron.

## Verifikasi (2026-12-21)

- [x] `npm run check` 221 tes hijau; `npm install` bersih.
- [x] Uji jalan CDP pada `dist/win-unpacked/musicc.exe` dengan folder data terpisah: DB dibuat dan
      dimigrasi ke v3, 20 lagu terpindai, cover dibuat, lagu terputar, versi `v1.0.0` tampil, cek
      pembaruan selesai ("Belum ada rilis yang bisa dipasang di GitHub."), app kedua langsung keluar,
      tanpa error halaman. Screenshot Pengaturan dicek.
- [x] Rilis `v1.0.0` terbit (2026-12-21): tag `v1.0.0` → `43723c4`, tiga berkas terunggah, `releases/latest/download/latest.yml` bisa diakses publik dan cocok dengan build lokal.
- [x] Alur unduh + pasang pembaruan sungguhan (2026-12-21): Musicc 1.0.0 yang terpasang memperbarui dirinya
      ke 1.0.1 lewat **Periksa pembaruan → Mulai ulang & perbarui** (dicoba pengguna). Sesudahnya `musicc.exe`
      versi 1.0.1.0 dan entri uninstall "Musicc 1.0.1". Saat itu rilis v1.0.1 masih ganda, jadi
      pembaruan tetap jalan walau blockmap ada di rilis lain.
- ⚠️ Installer tidak ditandatangani (tidak ada sertifikat code signing): Windows SmartScreen
  menampilkan "Windows protected your PC" → **More info → Run anyway**.

## Cara merilis versi baru

Otomatis lewat GitHub Actions (`.github/workflows/rilis.yml`, ditambahkan 2026-12-21):

1. Naikkan `version` di `package.json` (mis. `1.0.1`), commit, push ke `main`.
2. Buat dan push tag yang **sama persis** dengan versinya:
   `git tag -a v<versi> -m "Musicc <versi>"` lalu `git push origin v<versi>`.
3. Workflow **Rilis** jalan di runner `windows-latest` (~10 menit ⚠️): cek tag = versi
   `package.json` (beda → gagal di awal), `npm ci`, `npm run check`, `electron-vite build`, lalu
   `electron-builder --win --publish never`, lalu `gh release create` (token bawaan `GITHUB_TOKEN`) menerbitkan rilis sekali jadi berisi `musicc-<versi>-setup.exe`, `.blockmap`, dan `latest.yml`. Progres: tab **Actions** di repo.
4. Cek berkasnya lewat API publik (`/repos/ayunisay/musicc/releases/latest`).
5. App yang terpasang menemukan versi baru dalam 6 jam, atau langsung lewat **Periksa pembaruan**.

Catatan:

- Menjalankan ulang workflow untuk tag yang sudah punya rilis akan gagal di langkah terakhir (rilisnya sudah ada); hapus rilisnya dulu kalau memang perlu diulang.
- v1.0.1 (2026-12-21) adalah rilis pertama lewat Actions: build dan tes lolos, tapi saat itu workflow memakai `electron-builder --publish always`, yang membuat **dua** rilis `v1.0.1` sekaligus dengan berkas terpecah (blockmap di satu, `.exe` + `latest.yml` di yang lain). Karena itu sekarang rilis dibuat dengan `gh`, dan skrip `release:win` dihapus. Kedua rilis ganda lalu dihapus, tag `v1.0.1` dipindah ke `7236c91` (versi tetap 1.0.1), dan workflow yang sudah diperbaiki menerbitkan ulang **satu** rilis v1.0.1 dengan ketiga berkas, ditandai Latest.
- Cara manual (cadangan kalau Actions bermasalah): `npm run build:win`, push tag, lalu di GitHub
  **Releases → Draft a new release**, pilih tag, unggah ketiga berkas dari `C:\laragon\www\musicc\dist`
  (jendela upload sering membuka folder lain, dan rilis pertama sempat berisi berkas yang salah), lalu
  **Publish release**.
