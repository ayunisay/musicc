# Ikon tray (di luar roadmap)

Status: DIRILIS di v1.0.4 (2026-12-22).

Dipilih user dari daftar fitur kenyamanan setelah rilis 1.0.3.

## Perilaku

- Ikon Musicc selalu ada di area notifikasi (dekat jam) selama app berjalan.
- Tooltip: `Judul — Artis · Musicc`, atau `Musicc` saat tidak ada lagu (dipotong ke 127 karakter,
  batas Windows).
- Klik / klik dua kali ikon: jendela dimunculkan.
- Klik kanan: judul lagu aktif (tidak bisa diklik), Putar/Jeda (label ikut status), Berikutnya,
  Sebelumnya, Tampilkan Musicc, Keluar. Tombol pemutar dimatikan saat tidak ada lagu. Tanda `&` di
  judul di-escape jadi `&&` supaya tidak dianggap penanda shortcut.
- Tombol X: **bawaan menyembunyikan jendela ke tray**, musik tetap diputar. Bisa diganti di
  Pengaturan → Jendela → "Tutup Musicc".
- Pertama kali jendela disembunyikan: pemberitahuan Windows "Musicc masih berjalan" (sekali saja,
  disimpan di setting `trayHintShown`).
- Membuka Musicc lagi (shortcut) saat tersembunyi: jendela dimunculkan (single-instance).
- Minimize tetap seperti biasa (ke taskbar).

## Kode

- `src/main/tray.ts`: membuat `Tray` (ikon 16/24/32 px dari `resources/icon.png`), menu, tooltip,
  pemberitahuan.
- `src/main/trayMenu.ts`: isi menu + tooltip (murni, dites).
- `src/main/services/tray.ts`: setting `closeToTray`, `trayHintShown`, validasi status dari renderer.
- IPC: `tray:setPlayback` (renderer → main), `settings:getCloseToTray/setCloseToTray`, event
  `player:command` (main → renderer: `toggle` / `next` / `prev`).
- `src/renderer/src/trayBridge.ts`: menjalankan perintah menu, mengirim status saat berubah.
- `src/main/index.ts`: `before-quit` menandai app benar-benar keluar (menu Keluar, pasang update,
  logout Windows), jadi tombol X tidak menahan jendela saat itu.

## Bug lama yang ikut diperbaiki

`app.quit()` saat jendela masih ada (sekarang: menu tray "Keluar") tidak pernah menutup app.
Penangan `will-quit` membatalkan quit untuk menutup scanner + DB, lalu memanggil `app.quit()` lagi,
tapi panggilan itu masih di dalam proses quit yang dibatalkan dan diabaikan Electron. Sudah ada
sebelum tray (dicek dengan kode lama). Lewat tombol X tidak kena, karena jalurnya lewat
`window-all-closed`. Perbaikan: panggilan kedua ditunda `setTimeout(…, 0)`.

## Verifikasi (2026-12-22)

- `npm run check`: 269 tes lulus (9 tes baru di `tests/tray.test.ts`).
- Uji app hasil build dengan data terisolasi (CDP + inspector proses main), 19/19 lulus: perintah
  menu Jeda/Putar/Berikutnya/Sebelumnya, X menyembunyikan jendela dan musik tetap jalan,
  pemberitahuan tercatat sekali, membuka Musicc lagi memunculkan jendela, "Keluar" menutup app
  (kode 0), sakelar "Tutup Musicc" membuat X menutup app, tidak ada error di log.
- Screenshot otomatis gagal menangkap area tray; setelah update ke 1.0.4 user mengecek sendiri ikon,
  menu klik kanan, dan tombol X, dan semuanya jalan ("udah bisa aman").

## Tombol thumbnail taskbar ⏮ ⏯ ⏭ (2026-12-22, belum dirilis)

User memilih opsi A: ikon taskbar tetap ada saat jendela terbuka atau di-minimize (dengan tombol
⏮ ⏯ ⏭ saat kursor diarahkan ke ikonnya), dan hilang saat jendela disembunyikan ke tray. Tombolnya
menempel di ikon taskbar, jadi tidak bisa ada tanpa ikon taskbar.

- Ikon digambar di kode (`src/main/thumbarIcons.ts`: bentuk di kisi 16×16, tepi dihaluskan,
  disimpan sebagai PNG 16/20/24/32 px), putih di taskbar gelap dan hitam di taskbar terang
  (`nativeTheme.shouldUseDarkColorsForSystemIntegratedUI`).
- Ikon tengah ikut status (⏸ Jeda / ▶ Putar); semua tombol mati saat tidak ada lagu.
- Dipasang ulang saat jendela muncul lagi dan saat tema Windows berganti.
- Temuan: `flags: ['enabled']` membuat `setThumbarButtons` mengembalikan `false` dan tombol tidak
  terpasang di Electron 44, padahal dokumentasinya menyebut itu nilai bawaan. Tanpa flag, `[]`,
  `['disabled']`, dan `['dismissonclick']` diterima. Jadi tombol aktif dikirim tanpa flag.

Verifikasi: `npm run check` 273 tes (4 tes baru). Uji app hasil build dengan data terisolasi 13/13:
Windows menerima tombolnya, klik ⏯/⏭/⏮ menjeda, memutar, dan berganti lagu, ikon tengah berubah,
tombol terpasang lagi setelah jendela disembunyikan lalu dimunculkan, "Keluar" tetap menutup app.
Gambar ikon dicek dengan mata dari PNG yang disimpan. Tampilan di taskbar sungguhan belum dicek.
