# Favorit (di luar roadmap) — rencana & catatan

**Status: SELESAI (2026-12-21).** Diminta pengguna setelah M2 2.1–2.4 selesai, sebelum 2.6.

## Keputusan

Dipilih dengan pilihan bawaan yang paling umum; pengguna tidak meminta variasi.

| Hal         | Keputusan                                                                                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Penyimpanan | Tabel sendiri `favorites(track_id PK → tracks ON DELETE CASCADE, added_at)` (migrasi v3), bukan playlist biasa: tidak bisa diganti nama/dihapus, dan nama "Disukai" tetap bebas dipakai playlist |
| Urutan      | Terbaru disukai dulu; tanpa ubah urutan manual. Sukai banyak sekaligus: urutan input dipertahankan                                                                                               |
| Tombol ❤    | Baris lagu (kolom sendiri; hati kosong muncul saat diarahkan, hati terisi selalu tampil), bar Now Playing, menu klik kanan ("Sukai" / "Hapus dari Disukai")                                      |
| View        | "Disukai" di sidebar, paling atas bagian Playlist; daftar virtual, Putar semua / Acak. Batal sukai di sana → baris hilang                                                                        |
| Antrean     | Sumber `{ kind: 'liked', live: true }`: favorit berubah → antrean menyesuaikan lewat `syncWithSource` (mekanisme M2 2.3)                                                                         |
| Status hati | Renderer menyimpan himpunan id favorit (`favorites.ts`), diperbarui optimistik lalu dari event `favorites:changed`. `TrackRow` tidak diubah                                                      |

## IPC

| Channel                   | Req                   | Res                                         |
| ------------------------- | --------------------- | ------------------------------------------- |
| `favorites:ids`           | `{ playableOnly }`    | `number[]` terbaru dulu                     |
| `favorites:list`          | –                     | `TrackRow[]` termasuk file hilang           |
| `favorites:set`           | `{ trackIds, liked }` | `{ changed }`; id tak dikenal dilewati      |
| Event `favorites:changed` | `{}`                  | juga dikirim setelah folder pustaka dihapus |

## Verifikasi

- [x] `tests/favorites.test.ts` (7 tes: urutan, dobel, batch, batal, `playableOnly`, cascade folder, migrasi v2 → v3, validasi). `npm run check` 221 tes hijau.
- [x] Uji jalan CDP 2026-12-21, 15/15 lolos: ❤ di baris (tersimpan, terbaru dulu, hati terisi, toast), menu klik kanan "Sukai", halaman Disukai, putar Disukai → antrean = favorit, batal sukai di halaman → hilang dari antrean dan daftar, batal sukai lagu aktif dari pemutar → lagu tetap jalan. Screenshot dicek; hati yang disukai sempat berubah hitam saat baris diarahkan, sudah diperbaiki.
- Ikut dirapikan: logika daftar virtual dipindah ke `useVirtualRange.ts`, dipakai halaman Playlist dan Disukai.
