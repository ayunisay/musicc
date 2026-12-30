# Rekap ala "Wrapped" (di luar roadmap)

Halaman **Rekap** di sidebar: lagu dan artis yang paling sering diputar, waktu dengar, dan jam favorit.

| Hal              | Keputusan                                                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Kapan dihitung   | Didengar 30 detik atau separuh lagu (mana yang lebih dulu). Jeda, lompat posisi, dan laptop tidur tidak dihitung                         |
| Penyimpanan      | Tabel `plays` (migrasi v6), per fingerprint dan tanpa foreign key: riwayat bertahan walau file dipindah, tag diedit, atau folder dihapus |
| Lagu dobel       | File identik dihitung sebagai satu lagu; "Buang" memindahkan riwayat ke salinan yang disimpan                                            |
| Periode          | Bulan ini dan per tahun, memakai waktu lokal                                                                                             |
| "Unknown Artist" | Tidak masuk daftar artis teratas                                                                                                         |
| Privasi          | Hanya di `library.db` di komputer pengguna; tidak ada yang dikirim                                                                       |

Riwayat baru terkumpul sejak fitur ini terpasang. `src/renderer/src/audio/playTracker.ts` menghitung
waktu dengar, `src/main/services/plays.ts` menyimpan dan merangkum.
