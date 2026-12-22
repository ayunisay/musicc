# Deteksi lagu dobel (di luar roadmap)

Status: selesai di kode (2026-12-22), belum dirilis.

Dipilih user dari daftar fitur kenyamanan (nomor 10). Saat dibuat, pustaka user (14 lagu) belum
punya lagu dobel; fitur ini untuk lagu yang ditambahkan nanti.

## Keputusan user (2026-12-22)

- **Cara deteksi: file sama + rip lain.**
  - _Identik_: fingerprint audio sama (file yang sama disalin ke tempat lain).
  - _Kemungkinan sama_: judul sama (setelah embel-embel seperti "(Official Audio)", "[MV]",
    "(Lyrics)" dibuang dan dinormalisasi), artis sama (artis tak dikenal cocok dengan siapa saja),
    durasi selisih ≤ 3 detik. Versi lain seperti "(Live)" tetap dibedakan.
  - Lagu yang hilang dari disk tidak ikut.
- **Tindakan: buang ke Recycle Bin.** File dipindah lewat `shell.trashItem` (bisa dikembalikan).
  Playlist dan ❤ milik lagu itu dipindah ke salinan yang disimpan, dengan urutan di playlist tetap;
  kalau salinan itu sudah ada di playlist yang sama, salinan yang dibuang cukup dihapus. Salinan
  yang disarankan disimpan: bitrate tertinggi, lalu file terbesar, lalu yang lebih dulu masuk.
- **Tempat: halaman + pemberitahuan.** Menu "Lagu dobel" (dengan jumlah kelompok) muncul di sidebar
  hanya kalau ada lagu dobel. Saat lagu yang baru ditambahkan ternyata dobel, muncul toast.
- Tambahan dari saya: tombol **"Bukan dobel"** untuk kelompok "kemungkinan sama". Disimpan per
  pasangan fingerprint (tabel `duplicate_ignores`, migrasi v5), jadi tetap berlaku walau file
  dipindah atau tag-nya diedit. Salinan baru yang masuk kemudian tetap terdeteksi.

## Kode

- `src/main/services/duplicates.ts`: `dupTitleKey`, `groupDuplicates` (union-find), `pickKeeper`,
  `listDuplicates`, `countDuplicates`, `ignoreDuplicates`, `planTrash`, `forgetTrashed`.
- `planTrash` menolak kalau kedua lagu tidak ada di kelompok dobel yang sama, supaya renderer tidak
  bisa membuang file sembarangan. File dibuang dulu; kalau gagal, pustaka tidak diubah.
- IPC: `duplicates:list`, `duplicates:count`, `duplicates:trash`, `duplicates:ignore`.
- Renderer: `src/renderer/src/duplicates.ts` (jumlah + toast saat `library:changed` membawa lagu
  baru), `views/DuplicatesView.tsx`, item sidebar dengan badge.

## Verifikasi (2026-12-22)

- `npm run check`: 284 tes lulus (11 tes baru di `tests/duplicates.test.ts`).
- Uji app hasil build dengan data terisolasi, 19/19 lulus: salinan identik terdeteksi saat scan
  pertama (angka 1 + toast), rip lain yang ditambahkan saat app berjalan terdeteksi (angka 2 +
  toast), halaman menampilkan kelompok "identik" dan "kemungkinan sama", dialog konfirmasi menyebut
  playlist dan ❤ yang dipindah, "Buang" memindahkan file ke Recycle Bin dan memindah playlist + ❤
  ke salinan yang disimpan, "Bukan dobel" menghilangkan kelompok dan menu sidebar, dan tetap begitu
  setelah app dibuka ulang. Tidak ada error di log.
- Screenshot halaman dicek di tema terang dan gelap.
- Salinan uji yang terbuang ke Recycle Bin sudah dihapus lagi (hanya yang asalnya dari folder uji).
