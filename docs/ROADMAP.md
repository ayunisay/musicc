# Roadmap — Musicc (pemutar musik offline)

## Stack (diputuskan 2026-12-16)

| Lapisan      | Pilihan                                                     |
| ------------ | ----------------------------------------------------------- |
| Shell        | Electron (target awal: Windows)                             |
| Bahasa       | TypeScript di semua lapisan                                 |
| Build        | electron-vite                                               |
| UI           | React (+ `dnd-kit` untuk drag-and-drop)                     |
| Database     | SQLite via `better-sqlite3` (FTS5 tersedia di build bawaan) |
| Tag          | `music-metadata`                                            |
| Watch folder | `chokidar`                                                  |
| Audio        | Web Audio API di renderer                                   |
| Tes          | Vitest                                                      |

Lintas device (diputuskan 2026-12-16): yang didukung (A) pindah ke laptop baru dan (B) playlist yang sama di beberapa laptop, lewat **ekspor/impor playlist berbasis fingerprint** (tahap 2.6–2.7). File database **tidak** disinkronkan lewat cloud, karena rawan rusak dan path-nya spesifik per mesin. Streaming ke HP dan akun/cloud di luar cakupan.

Keputusan lain: EQ **10-band** (mode 5-band = tampilan sederhana di atasnya). Tokenizer pencarian diputuskan di tahap 1.1 setelah benchmark.

## Aturan kerja untuk agent

- Satu tahap = satu tugas agent. Kerjakan berurutan kecuali ditandai "paralel".
- **Hanya satu agent yang boleh menambah migrasi DB dalam satu waktu.** Migrasi tidak pernah diubah setelah di-merge, selalu tambah migrasi baru.
- Kontrak IPC (`src/shared/ipc-contract.ts`) adalah sumber kebenaran antar main ↔ renderer. Ubah kontrak dulu, baru implementasi.
- Tahap selesai = semua DoD terpenuhi + `npm test` dan `npm run typecheck` hijau.
- Detail tiap tahap ada di `docs/specs/`.

---

## Milestone 0 — Fondasi

| #      | Tahap                   | Hasil                                                                                                                                            | DoD                                                                                                            |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| 0.1 ✅ | Kerangka project        | Electron + Vite + React + TS, struktur folder, IPC bertipe, Vitest, lint                                                                         | Lihat `specs/M0-fondasi-0.1-0.2.md`                                                                            |
| 0.2 ✅ | Database & migrasi      | Koneksi, runner migrasi, skema v1, normalisasi teks                                                                                              | Lihat `specs/M0-fondasi-0.1-0.2.md`                                                                            |
| 0.3 ✅ | Generator pustaka dummy | Skrip pembuat 5–10 ribu file audio pendek bertag acak                                                                                            | Satu perintah menghasilkan pustaka uji                                                                         |
| 0.4 ✅ | Pemindai pustaka        | Telusuri folder, baca tag di worker thread, upsert DB, ID stabil via fingerprint, watch via chokidar, event progres                              | File dipindah → `track_id` sama; file dihapus → `status='missing'`; pindai ulang tanpa perubahan → 0 penulisan |
| 0.5 ✅ | Audio engine            | Custom protocol `musicc-media://` (dukung range request); graf `source → slot DSP (pass-through) → master gain → output`; play/pause/seek/volume | MP3/FLAC/M4A diputar, seek akurat, tanpa klik saat pause/ganti lagu                                            |
| 0.6 ✅ | Queue Manager           | Antrean `track_id[]`, indeks aktif, urutan acak, repeat, referensi sumber; persisten                                                             | Unit test next/prev/acak/repeat; antrean pulih setelah restart                                                 |
| 0.7 ✅ | UI dasar                | Daftar pustaka virtualized, bar Now Playing                                                                                                      | Scroll 10 ribu lagu mulus                                                                                      |

Paralel: setelah 0.2 selesai, **0.3, 0.4, 0.5** boleh dikerjakan bersamaan (0.4 tidak menambah migrasi kecuali disepakati).
**Gerbang:** playback & transisi antar-lagu stabil sebelum M1.

Di luar roadmap, sudah jadi (2026-12-17): tema manual, perapian judul otomatis, lirik (`.lrc`/`.txt`/tag + romanisasi dasar), ikon `lucide-react` + ikon app. Detail di `specs/M0-0.7-ui.md` bagian "Tambahan di luar lingkup".

**Tampilan album dihapus (2026-12-21, keputusan pengguna):** pustaka pengguna berisi lagu tanpa tag album (hasil unduhan YouTube), jadi menu Album selalu kosong. Yang dihapus: menu & halaman Album, kolom/sortir Album, bagian Album di halaman artis, IPC `albums:*`. Tabel `albums` tetap ada karena cover lagu dan avatar artis memakainya. Akibatnya untuk M1: grup hasil pencarian "Album" (1.2) tidak dibuat kecuali diputuskan lain.

**Favorit (2026-12-21, di luar roadmap):** tombol ❤ + playlist otomatis "Disukai", tabel `favorites` (migrasi v3). Detail di `specs/favorit.md`.

**Normalisasi volume (2026-12-22, di luar roadmap, rilis 1.0.2; perbaikan analisis 1.0.3):** tiap lagu dianalisis sekali (LUFS, BS.1770), hasil disimpan di `tracks` (migrasi v4), volume disamakan ke −14 LUFS saat diputar; sakelar di Pengaturan → Pemutaran. Detail di `specs/normalisasi-volume.md`.

**Ikon tray (2026-12-22, di luar roadmap, rilis 1.0.4):** ikon Musicc di dekat jam dengan menu Putar/Jeda, Berikutnya, Sebelumnya, Tampilkan, Keluar; tombol X menyembunyikan jendela ke tray (bisa diganti di Pengaturan → Jendela). Sekaligus memperbaiki bug lama: `app.quit()` saat jendela masih ada tidak menutup app. Tombol ⏮ ⏯ ⏭ di thumbnail taskbar menyusul di rilis 1.0.5. Rincian di `docs/specs/tray.md`.

**Lagu dobel (2026-12-22, di luar roadmap, rilis 1.0.6):** deteksi salinan identik (fingerprint sama) dan rip lain (judul + artis sama, durasi selisih ≤ 3 dtk); menu "Lagu dobel" di sidebar hanya saat ada, toast saat lagu baru ternyata dobel, "Buang" ke Recycle Bin dengan playlist + ❤ dipindah ke salinan yang disimpan, "Bukan dobel" (migrasi v5). Rincian di `docs/specs/lagu-dobel.md`.

## Milestone 1 — Pencarian instan

| #   | Tahap         | Hasil                                                                                                                           | DoD                                             |
| --- | ------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1.1 | Indeks FTS5   | External content table atas `tracks` + trigger; pakai `normalize()` dari `shared/`; putuskan tokenizer `unicode61` vs `trigram` | Insert/update/delete lagu → indeks ikut berubah |
| 1.2 | Layanan query | Hasil berkelompok Lagu/Artis/Album (+slot Playlist kosong); bobot kolom + bonus awalan judul; limit per grup                    | p95 < 50 ms pada 10 ribu lagu                   |
| 1.3 | UI pencarian  | `Ctrl+K` & `/` (diabaikan di input), debounce ~80 ms, highlight, navigasi keyboard, putar/tambah ke antrean                     | Dapat dipakai penuh tanpa mouse                 |

## Milestone 2 — Playlist kustom

| #      | Tahap                       | Hasil                                                                                                                                                                                                                                                                                | DoD                                                                                                                                                                        |
| ------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1 ✅ | Skema                       | `playlists`; `playlist_tracks(playlist_id, track_id, position, added_at)`, satu lagu sekali per playlist (diputuskan 2026-12-21); cascade                                                                                                                                            | Migrasi lolos tes                                                                                                                                                          |
| 2.2 ✅ | Layanan CRUD                | Buat/ubah/hapus/duplikasi, tambah banyak, hapus lagu, reorder (tulis ulang posisi dalam 1 transaksi)                                                                                                                                                                                 | Semua operasi atomik & teruji                                                                                                                                              |
| 2.3 ✅ | Integrasi antrean           | Antrean = salinan yang tetap terhubung ke playlist sumber; perubahan masuk tanpa memutus lagu aktif; lagu aktif yang dihapus tetap selesai diputar                                                                                                                                   | Skenario tersebut teruji                                                                                                                                                   |
| 2.4 ✅ | UI                          | Menu "Tambah ke Playlist", halaman detail + drag-and-drop, Putar Semua / Acak, penanda file hilang + tautkan ulang                                                                                                                                                                   | Urutan tersimpan setelah restart                                                                                                                                           |
| 2.5    | Pencarian playlist          | Isi slot Playlist di 1.2                                                                                                                                                                                                                                                             | Playlist muncul di hasil                                                                                                                                                   |
| 2.6    | Ekspor/impor playlist       | Ekspor ke `.musicc-playlist.json` (lagu diidentifikasi lewat **fingerprint** + judul/artis/durasi sebagai cadangan) dan `.m3u8` (untuk app lain). Impor = buat playlist baru; pencocokan: fingerprint → `normalize(judul+artis)` + durasi ±2 dtk. Laporkan "X dari Y lagu ditemukan" | Ekspor → impor ke DB baru dengan file yang sama di path berbeda → urutan identik; file yang di-retag tetap cocok; lagu tak ditemukan dilaporkan, tidak membuat impor gagal |
| 2.7    | Sinkron (opsional, ditunda) | Pilih folder (mis. OneDrive); playlist diekspor otomatis ke sana saat berubah dan diimpor saat app dibuka/folder berubah. Konflik: `updated_at` terbaru menang per playlist                                                                                                          | Dua profil app berbagi satu folder → perubahan playlist di satu sisi muncul di sisi lain                                                                                   |

## Milestone 3 — Equalizer

| #   | Tahap                | Hasil                                                                                                                           | DoD                                              |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 3.1 | Rantai DSP           | Di slot DSP 0.5: preamp → `lowshelf` + 8× `peaking` + `highshelf` (31 Hz–16 kHz), ±12 dB, preamp otomatis, bypass via ramp gain | Tanpa clipping saat semua +12; toggle tanpa klik |
| 3.2 | Preset & persistensi | Flat, Bass Boost, Vocal, Rock, Pop, Acoustic + kustom; disimpan di SQLite                                                       | Status EQ pulih setelah restart                  |
| 3.3 | UI                   | Slider vertikal + label dB, On/Off, Reset Flat, dropdown preset                                                                 | Dapat dipakai dengan keyboard                    |

## Milestone 4 — Rilis (opsional)

`electron-builder`: installer Windows, ikon, auto-update bila perlu.

**Status (2026-12-21) ✅:** installer sekali klik + pembaruan otomatis lewat GitHub Releases; rilis `v1.0.0` sudah terbit. Rilis berikutnya otomatis lewat GitHub Actions (push tag `v<versi>`). Detail dan cara merilis di `specs/M4-rilis.md`.
