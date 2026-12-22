# Normalisasi volume (di luar roadmap) — rencana

**Status: DIKERJAKAN — N1 dan N2 selesai (2026-12-22).** Diminta pengguna setelah M4. Lagu pengguna hasil unduhan YouTube,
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

- Antrean: ambil `loudness:pending`, proses satu per satu, simpan hasil; mulai lagi saat event
  scan selesai. Berhenti saat fitur dimatikan.
- Dekode lewat `OfflineAudioContext.decodeAudioData`, kirim data kanal ke worker (transfer, tanpa
  salin), worker menjalankan N1.

### N4 — Engine, pemutar, Pengaturan

- Engine: GainNode `norm` baru di antara `fade` dan slot DSP. Gain diatur saat lagu dimuat, di
  dalam fade supaya tidak ada lompatan volume.
- Pemutar: ambil `loudness:get` saat ganti lagu; fitur mati / belum dianalisis → gain 1.
- Pengaturan → bagian Pemutaran: sakelar "Normalisasi volume" + status "12 / 14 lagu dianalisis".

### N5 — Verifikasi dan rilis

- `npm run check` hijau.
- Uji jalan CDP dengan dua file uji yang kerasnya beda jauh: keduanya dianalisis, gain berbeda
  sesuai hitungan, sakelar mati → gain 1.
- Coba dengar di app sungguhan oleh pengguna, lalu rilis **1.0.2** lewat tag (GitHub Actions).
