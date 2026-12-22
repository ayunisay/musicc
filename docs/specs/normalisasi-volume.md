# Normalisasi volume (di luar roadmap) — rencana

**Status: DIRILIS di v1.0.2 (2026-12-22); perbaikan analisis di v1.0.3.** Diminta pengguna setelah M4. Lagu pengguna hasil unduhan YouTube,
jadi kerasnya beda-beda antar lagu.

## Cara kerja

1. Setiap lagu dianalisis **sekali**: tingkat keras (loudness terintegrasi, LUFS, metode
   ITU-R BS.1770 / EBU R128) dan puncak sampel.
2. Hasilnya disimpan sebagai kolom di baris `tracks` yang sama. File lagu tidak diubah dan tidak
   disalin.
3. Saat diputar, satu GainNode menggeser volume lagu ke target yang sama. Tidak ada analisis saat
   memutar.

Kapan analisis jalan:

| Kejadian                           | Yang dianalisis                                                      |
| ---------------------------------- | -------------------------------------------------------------------- |
| Fitur pertama kali aktif           | Semua lagu yang belum punya hasil, satu per satu di belakang         |
| Lagu baru masuk (scan selesai)     | Lagu baru saja                                                       |
| App dibuka                         | Cuma lagu yang belum punya hasil (misalnya analisis terputus)        |
| File lagu berubah (ukuran / mtime) | Lagu itu: hasil lama dihapus oleh scanner, lalu dianalisis lagi      |
| Lagu diputar sebelum dianalisis    | Diputar dengan volume asli; hasil dipakai mulai pemutaran berikutnya |

## Keputusan (disetujui pengguna 2026-12-22)

| Hal                | Usulan                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bawaan             | **Aktif**, bisa dimatikan di Pengaturan                                                                                                                                |
| Target             | **−14 LUFS** (setara bawaan Spotify / YouTube ⚠️ dari ingatan)                                                                                                         |
| Lagu terlalu pelan | Dinaikkan paling banyak sampai puncaknya menyentuh −1 dBFS, dan maksimal +6 dB. Tanpa limiter, jadi tidak ada distorsi                                                 |
| Tag ReplayGain     | Diabaikan di versi pertama: hasil rip YouTube biasanya tidak punya ⚠️, dan `music-metadata` di project ini tidak memberikannya sebagai field umum ✅ (`lib/type.d.ts`) |
| Tempat analisis    | Renderer: `fetch` URL `musicc-media://` → `decodeAudioData` (dekoder bawaan Chromium, tanpa ffmpeg / dependensi baru) → hitung LUFS di Web Worker                      |
| Laju               | Satu lagu sekaligus, mulai ±5 dtk setelah app dibuka, jeda singkat antar lagu supaya laptop tidak terasa berat                                                         |
| Gagal dekode       | Ditandai gagal untuk versi algoritma ini, tidak dicoba ulang setiap app dibuka. Lagu diputar dengan volume asli                                                        |

Catatan memori ⚠️ (perkiraan): satu lagu 4 menit stereo 44,1 kHz terdekode ±85 MB sementara, lalu
dilepas. Karena satu per satu, puncaknya cuma satu lagu.

## Langkah

### N1 — Algoritma loudness (`src/shared/loudness.ts`)

**Selesai 2026-12-22.** `tests/loudness.test.ts` 16 tes (koefisien 48 kHz = tabel BS.1770-4, sinus −23 dBFS → −23,0 LUFS di 48 dan 44,1 kHz, gerbang absolut dan relatif, mono sebagai dual-mono, potongan acak = sekali kirim, batas gain). Kecepatan: lagu stereo 4 menit 44,1 kHz diukur dalam 0,5–0,9 dtk di laptop pengguna (Node 22).

- Fungsi murni: filter K-weighting (koefisien dihitung untuk sample rate apa pun), blok 400 ms
  tumpang-tindih 75 %, gerbang absolut −70 LUFS, gerbang relatif −10 LU, puncak sampel.
- `normalizeGain(lufs, peak, opsi)` → gain linear sesuai target, batas puncak, dan batas +6 dB.
- Tes dengan sinyal buatan: sinus 1 kHz stereo −23 dBFS → −23,0 LUFS (kasus uji EBU Tech 3341 ⚠️
  dicek saat implementasi), hening, sinyal pendek, gating, batas gain.

### N2 — Database, scanner, IPC

**Selesai 2026-12-22.** Migrasi v4 (+ indeks `loudness_ver`); `src/main/services/loudness.ts`; `LOUDNESS_VERSION` di `src/shared/loudness.ts`. Hasil cuma dibuang saat **fingerprint audio** berubah (`CASE WHEN fingerprint = @fingerprint` di UPDATE scanner), jadi edit tag atau pindah file tidak memicu analisis ulang. `loudness:pending` mengembalikan `{ id, fingerprint }`, dan `loudness:save` hanya menyimpan bila fingerprint masih sama (file berubah selama dianalisis → `saved: false`). Lagu `missing` / `error` tidak dianalisis. `tests/loudness-service.test.ts` 12 tes; `npm run check` 249 tes hijau.

- Migrasi v4: `tracks.loudness_lufs REAL`, `tracks.loudness_peak REAL`,
  `tracks.loudness_ver INTEGER` (NULL = belum; `ver` diisi tapi `lufs` NULL = gagal).
- Scanner: saat file berubah dan baris di-UPDATE, ketiga kolom dikosongkan.
- `services/loudness.ts` + IPC: `loudness:pending` (id lagu yang perlu dianalisis),
  `loudness:save` (hasil atau gagal), `loudness:get` (hasil satu lagu), `loudness:stats`
  (sudah / total, untuk Pengaturan), `settings:getNormalize` / `settings:setNormalize`.
- Tes: migrasi v3 → v4, pending / save / gagal, reset saat file berubah, cascade hapus folder.

### N3 — Penganalisis di renderer (`audio/analyzer.ts` + worker)

**Selesai 2026-12-22.** `src/renderer/src/audio/analyzer.ts` (logika, tanpa DOM, dites) + `src/renderer/src/loudness.ts` (sambungan IPC / fetch / `OfflineAudioContext.decodeAudioData`), dimulai dari `main.tsx`.

Perubahan dari rencana:

- **Tanpa Web Worker.** Pengukur N1 bisa bertahap, jadi audio hasil dekode diukur per potongan 1 detik di thread renderer dengan jeda ke event loop setiap ±12 ms kerja. Data tidak perlu disalin ke worker (hemat ±85 MB per lagu) dan CSP tidak perlu `worker-src`.
- **CSP** di `src/renderer/index.html` ditambah `connect-src 'self' musicc-media:` supaya `fetch` file lagu diizinkan.
- **Sample rate dekode:** 44,1 kHz; lagu > 10 menit 16 kHz (hemat memori); lagu > 30 menit tidak dianalisis (ditandai gagal). Karena itu `loudness:pending` kini juga mengembalikan `durationMs`.
- **Gagal mengambil file** (`FetchFailed`) tidak ditandai gagal: dilewati di sesi ini, dicoba lagi saat app dibuka berikutnya. Gagal **dekode** ditandai gagal.

Verifikasi: `tests/analyzer.test.ts` 10 tes; `npm run check` 259 tes hijau. Uji jalan di Electron hasil build (data terisolasi, 2026-12-22): WAV sinus −10 dBFS → −9,99 LUFS, −30 dBFS → −29,99 LUFS, satu MP3 hasil rip YouTube dari pustaka pengguna → −5,64 LUFS (puncak 1,0), semuanya tersimpan ±8,7 dtk setelah app dibuka (termasuk jeda awal 5 dtk), tanpa error CSP. File rusak berstatus `error` dan tidak dianalisis.

- Antrean: ambil `loudness:pending`, proses satu per satu, simpan hasil; mulai lagi saat event
  scan selesai. Berhenti saat fitur dimatikan.
- Dekode lewat `OfflineAudioContext.decodeAudioData`, kirim data kanal ke worker (transfer, tanpa
  salin), worker menjalankan N1.

### N4 — Engine, pemutar, Pengaturan

**Selesai 2026-12-22.** Engine: GainNode `norm` (fade → norm → slot DSP), `setGainResolver()` dipanggil di dalam `load()` yang sudah berantrean (jadi klik beruntun tidak tertukar), `setTrackGain()` dihaluskan ±0,1 dtk; gain yang dipakai terlihat di atribut `data-gain` elemen `<audio data-musicc="engine">`. Renderer `loudness.ts`: cache gain per lagu (dibuang saat analisis lagu itu selesai, file berubah, atau sakelar diubah), lagu aktif langsung ikut saat analisisnya selesai atau sakelar diubah. Pengaturan → "Pemutaran": tombol "Normalisasi aktif" / "Mati" (gaya sama dengan pilihan tema) + status "N / M lagu dianalisis".

Uji jalan CDP di app hasil build (data terisolasi, 2026-12-22), 8/8 lolos: sinus 440 Hz −10 dBFS (−10,68 LUFS) → gain 0,6823; −30 dBFS → 1,9953 (dibatasi +6 dB); MP3 rip YouTube −5,64 LUFS → 0,3821; status "Semua lagu sudah dianalisis"; Mati → gain 1 dan tersimpan; Aktif lagi → gain kembali. `npm run check` 259 tes hijau (engine tidak punya tes unit; dicakup uji jalan).

- Engine: GainNode `norm` baru di antara `fade` dan slot DSP. Gain diatur saat lagu dimuat, di
  dalam fade supaya tidak ada lompatan volume.
- Pemutar: ambil `loudness:get` saat ganti lagu; fitur mati / belum dianalisis → gain 1.
- Pengaturan → bagian Pemutaran: sakelar "Normalisasi volume" + status "12 / 14 lagu dianalisis".

### N5 — Verifikasi dan rilis

**Rilis 2026-12-22:** versi 1.0.2 (`ccee53b`), tag `v1.0.2`; workflow GitHub Actions menerbitkan **satu** rilis "Musicc 1.0.2" berisi `latest.yml`, `musicc-1.0.2-setup.exe`, dan `.blockmap`, berlabel Latest (dicek lewat API publik). Belum: pengguna mencoba dengar di 14 lagunya.

- `npm run check` hijau.
- Uji jalan CDP dengan dua file uji yang kerasnya beda jauh: keduanya dianalisis, gain berbeda
  sesuai hitungan, sakelar mati → gain 1.
- Coba dengar di app sungguhan oleh pengguna, lalu rilis **1.0.2** lewat tag (GitHub Actions).

## Temuan setelah rilis 1.0.2 dan perbaikan 1.0.3

**2026-12-22, di laptop pengguna (Musicc 1.0.2 terpasang, 14 lagu):** analisis berhenti di tengah, dua kali. Sesi pertama: 11 lagu selesai, 3 sisanya tertahan lebih dari 8 menit. Setelah app dibuka ulang: 1 lagu selesai, 2 tertahan lagi. Begitu jendela Musicc dibawa ke depan, kedua lagu itu langsung selesai. Ketiga file sehat: salinannya teranalisis normal di app uji (±10 dtk), juga saat sambil memutar dan pindah lagu.

Penyebab yang paling mungkin: Electron memperlambat timer halaman yang tidak terlihat (`backgroundThrottling`, bawaan `true` ✅ `electron.d.ts`), dan penganalisis memakai `setTimeout` untuk jeda antar potongan. ❓ Belum bisa ditiru di app uji: jendela yang di-minimize tetap "visible" dan timer tidak melambat, baik dengan maupun tanpa perbaikan. Dugaan pemicunya jendela yang tertutup jendela lain.

Perbaikan 1.0.3:

- `backgroundThrottling: false` di jendela utama (`src/main/index.ts`).
- Batas waktu 90 dtk per lagu (`TRACK_TIMEOUT_MS`): lagu yang macet dilewati, lagu berikutnya tetap jalan.
- Gagal sementara (gagal diambil / lewat batas waktu) dicoba lagi setelah 5 menit, paling banyak 3 kali per sesi (`RETRY_MS`, `MAX_ATTEMPTS`), dan alasannya ditulis ke console (`[loudness] ... dilewati sementara`). Sebelumnya lagu seperti ini dilewati diam-diam sampai app dibuka ulang.
- 2 tes baru (batas waktu, percobaan ulang); `npm run check` 261 tes hijau.

Cara memastikan di laptop pengguna: tambah lagu baru saat jendela Musicc tertutup jendela lain, lalu cek Pengaturan → Pemutaran.
