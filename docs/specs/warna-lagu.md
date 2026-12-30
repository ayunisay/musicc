# Warna ikut lagu (di luar roadmap)

Warna app berubah mengikuti lagu yang diputar. Sebagian besar lagu pengguna tidak punya cover, jadi
cover tidak boleh menjadi syarat.

| Hal          | Keputusan                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| Sumber warna | Rona dominan cover; tanpa cover / hitam-putih / gagal dimuat → hash judul + artis (`shared/trackColor.ts`) |
| Keterbacaan  | Hanya rona yang berubah. Terang dan pekat dikunci di `main.css` (`oklch`) untuk tema terang dan gelap      |
| Tanpa cover  | Kotak cover di pemutar dan antrean diberi gradasi warna lagunya                                            |
| Pengaturan   | Tampilan → "Warna ikut lagu" / "Warna tetap"; key `trackColor`, bawaan aktif                               |
| Penyimpanan  | Rona dihitung saat lagu berganti, tidak disimpan. Tanpa migrasi                                            |
