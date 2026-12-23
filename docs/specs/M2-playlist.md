# M2 — Playlist kustom — rencana

**Status: BERJALAN.** 2.1 selesai (`5501e3b`), 2.2 selesai (`c707936`), 2.4 selesai (`55cdafc`, dikerjakan sebelum 2.3 atas permintaan pengguna supaya bisa langsung dicoba), 2.3 selesai (2026-12-21). Berikutnya 2.6. Urutan kerja: 2.1 → 2.2 → 2.3 → 2.4 → 2.6. Tahap 2.5 menunggu M1, tahap 2.7 ditunda.

## Keputusan pengguna (2026-12-21)

| Hal                | Keputusan                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lagu dobel         | **Satu lagu hanya boleh masuk sekali per playlist** (berbeda dari roadmap awal). Ditegakkan di DB. Menambah lagu yang sudah ada → dilewati, pengguna diberi tahu jumlah yang dilewati |
| CRUD               | Sesuai roadmap: buat, ganti nama, hapus, duplikasi, tambah banyak, hapus lagu, ubah urutan                                                                                            |
| 2.7 sinkron        | **Ditunda**, diputuskan setelah 2.4 jadi. Opsi yang dibahas: folder pilihan (OneDrive/Drive/Syncthing), Google Drive `appDataFolder` lewat akun Google, Firebase (Auth + Firestore)   |
| File lagu di cloud | Di luar M2. Lagu tetap di laptop masing-masing; hanya daftar playlist yang nanti bisa disinkronkan                                                                                    |

## Keputusan rinci (2026-12-21)

Nomor 1, 2, 4, 6 dipilih pengguna; nomor 3 dan 5 memakai usulan bawaan (bisa diubah).

1. **Folder pustaka dihapus** → lagunya terhapus dari DB dan ikut hilang dari playlist (cascade). Sebelum menghapus, tampilkan peringatan "N lagu dari folder ini ada di M playlist".
2. **Nama playlist unik** (tanpa beda huruf besar/kecil dan spasi berlebih, lewat `playlistNameKey()`: NFKC + lowercase. Sengaja bukan `normalize()`, yang membuang tanda baca sehingga "Rock!" dan "Rock?" bentrok, dan nama dari simbol saja jadi kosong). Nama bentrok saat duplikasi/impor → "Nama (2)".
3. **Urutan playlist di sidebar**: urut nama.
4. **"Tambah ke Playlist"**: menu klik kanan di baris lagu (view Lagu, detail Album/Artis/Playlist) dengan submenu daftar playlist + "Playlist baru…", sekalian "Putar" dan "Buka di Explorer". Ditambah tombol "Tambah ke playlist" di header detail Album/Artis.
5. **Tautkan ulang file hilang**: lagu yang dipindah/di-rename di dalam pustaka sudah tersambung otomatis lewat fingerprint (0.4). Penggantian manual ("Ganti dengan lagu lain…") ditunda sampai M1, karena butuh pencarian untuk memilih pengganti. Di 2.4 cukup tanda "file hilang" + tombol hapus dari playlist.
6. **Edit antrean manual** (pindah/hapus item) saat memutar playlist → tautan antrean ke playlist putus; perubahan playlist sesudahnya tidak masuk ke antrean.

## 2.1 Skema (migrasi v2)

```sql
CREATE TABLE playlists (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  name_norm  TEXT    NOT NULL UNIQUE,   -- keputusan 2
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE playlist_tracks (
  playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  track_id    INTEGER NOT NULL REFERENCES tracks(id)    ON DELETE CASCADE,
  position    INTEGER NOT NULL,          -- 0..n-1 tanpa celah, dijaga layanan
  added_at    INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, track_id)    -- keputusan "satu lagu sekali"
) WITHOUT ROWID;

CREATE INDEX idx_playlist_tracks_order ON playlist_tracks(playlist_id, position);
CREATE INDEX idx_playlist_tracks_track ON playlist_tracks(track_id);
```

- Kolom `id` sendiri dari roadmap tidak diperlukan lagi karena lagu tidak boleh dobel; `(playlist_id, track_id)` sudah mengenali satu baris.
- `position` sengaja tidak `UNIQUE`, supaya reorder bisa menulis ulang posisi tanpa trik offset sementara. Keunikan dijaga layanan dan dites.
- Cascade butuh `foreign_keys = ON`, sudah dipasang di `db/connection.ts`.
- Batas: maks 20.000 lagu per playlist (sama dengan `MAX_QUEUE_ITEMS`).

**DoD:** migrasi lolos tes (`tests/migrate.test.ts`): tabel terbentuk, lagu dobel ditolak, hapus playlist / hapus lagu → baris `playlist_tracks` ikut terhapus.

## 2.2 Layanan CRUD

`src/main/services/playlists.ts`. Semua operasi tulis dalam satu transaksi dan memperbarui `updated_at`.

| Operasi      | Perilaku                                                                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| create       | Nama dirapikan (trim, tidak kosong, maks 200 karakter); opsional langsung diisi `trackIds`                                                                  |
| rename       | Nama bentrok → `INVALID_INPUT` dengan pesan jelas                                                                                                           |
| delete       | Cascade ke `playlist_tracks`                                                                                                                                |
| duplicate    | Salin isi + urutan; nama "Nama (salinan)", lalu "(salinan 2)" dst.                                                                                          |
| addTracks    | Ditambahkan di akhir sesuai urutan masuk; yang sudah ada / dobel di input / id tak dikenal dilewati. Mengembalikan `{ added, skipped }`                     |
| removeTracks | Hapus lalu rapatkan posisi jadi 0..n-1                                                                                                                      |
| reorder      | Terima urutan lengkap `trackIds`; harus berisi himpunan yang sama persis dengan isi playlist, kalau tidak → `INVALID_INPUT`. Posisi ditulis ulang sekaligus |

**DoD:** semua operasi atomik dan teruji, termasuk kasus gagal di tengah (tidak ada perubahan setengah jadi) dan posisi selalu 0..n-1.

- [x] Semua operasi teruji di `tests/playlists.test.ts` (26 tes). Gagal di tengah disimulasikan dengan TEMP TRIGGER yang `RAISE(ABORT)` untuk lagu tertentu; isi dan `updated_at` terbukti utuh.
- [x] Posisi 0..n-1 dicek di setiap tes lewat helper `order()`.
- [x] Batas 20.000 lagu: tambah yang melebihi batas ditolak utuh.

Catatan implementasi:

- Cascade karena folder pustaka dihapus juga meninggalkan posisi bolong, jadi `removeFolder` merapatkan posisi playlist yang terdampak dalam transaksi yang sama, lalu mengembalikan `changedPlaylistIds` supaya handler mengirim `playlist:changed`. Itu satu-satunya jalur lagu terhapus permanen (✅ `library.ts`).
- `updated_at` tidak berubah kalau addTracks/removeTracks tidak mengubah apa pun. Event `playlist:changed` dikirim untuk create, rename, delete (`deleted: true`), duplicate, dan perubahan isi.
- Create atau rename dengan nama bentrok → `INVALID_INPUT`; akhiran otomatis "(2)" hanya untuk duplikasi/impor.

## 2.3 Integrasi antrean

Antrean tetap salinan (`QueueState` 0.6), dengan `source = { kind: 'playlist', id, label }`. Main mengirim event `playlist:changed` setiap kali isi/nama playlist berubah. Kalau antrean masih tertaut ke playlist itu, renderer mengambil urutan terbaru dan menerapkan fungsi murni baru `syncWithSource(state, trackIds, rng)` di `shared/queue.ts`:

- Lagu dihapus dari playlist → dihapus dari antrean (`removeTracks`). Kalau itu lagu aktif → `detached`, tetap selesai diputar.
- Lagu ditambahkan → acak mati: masuk di akhir; acak hidup: disisipkan di posisi acak di antara lagu berikutnya.
- Urutan berubah → acak mati: lagu-lagu berikutnya mengikuti urutan baru, riwayat (sebelum lagu aktif) tetap; acak hidup: hanya `unshuffled` yang diperbarui.
- Lagu aktif tidak pernah terputus.
- Playlist diganti nama → label sumber ikut berubah. Playlist dihapus → antrean tetap, tautannya putus.
- Edit antrean manual → tautan putus (keputusan 6).

Karena lagu unik per playlist, item antrean bisa dicocokkan ke playlist cukup lewat `trackId`.

**DoD:** semua skenario di atas punya unit test di `tests/queue.test.ts`.

- [x] 15 unit test baru di `tests/queue.test.ts` (describe `syncWithSource`), `npm run check` 214 tes hijau.
- [x] Uji jalan CDP 2026-12-21, 13/13 lolos: putar semua → tertaut; tambah lagu → masuk akhir antrean; hapus lewat ✕ → hilang dari antrean; ubah urutan → lagu berikutnya ikut; ganti nama → label antrean ikut; hapus lagu aktif → tetap jalan; hapus item di panel antrean → tautan putus dan edit playlist berikutnya tidak mengubah antrean; putar lagi → tertaut lagi; playlist dihapus → antrean tetap, tautan putus.

Catatan implementasi (beda dari rencana di atas):

- Tautan disimpan sebagai `source.live: true` (ikut tersimpan di snapshot antrean). Edit manual = `enqueue` (termasuk "Putar berikutnya"/"Tambah ke antrean" dari menu klik kanan), `remove`, `move`, `clearUpcoming`. Acak/repeat tidak memutus tautan.
- **Acak mati: antrean disusun ulang persis mengikuti urutan playlist**, lagu aktif tetap aktif. Rencana awal "riwayat tetap" ditinggalkan: lagu yang dipindah ke atas lagu aktif akan hilang dari antrean dan tidak pernah diputar lagi.
- Lagu aktif yang dihapus menjadi `detached`; "berikutnya" lanjut ke lagu yang tadinya menyusul dan masih ada.
- Main tidak tahu soal antrean: renderer (`player.ts`) mendengar `playlist:changed`, mengambil `playlist:ids` + nama, lalu menerapkan `syncWithSource` + `relabelSource`. Hasil yang usang (ada perubahan lebih baru / antrean sudah diganti) dibuang.
- Ikut diperbaiki: `remove()` (0.6) kehilangan tanda `detached` saat item terakhir dihapus padahal lagu aktif sudah terlepas.

## 2.4 UI

- **Sidebar**: daftar playlist di bawah judul "Playlist" (menggantikan "Segera hadir"), tombol **+** untuk membuat playlist (input nama langsung di sidebar).
- **View Playlist** (`{ name: 'playlist'; id }` di `nav.ts`): header berisi nama, jumlah lagu, total durasi, tombol **Putar semua** / **Acak**, menu ganti nama / duplikasi / hapus (dengan konfirmasi). Daftar lagu dengan pegangan drag, tombol hapus per baris, tanda "file hilang" (sudah ada di `TrackRowItem`).
- **Drag-and-drop**: `@dnd-kit/core` + `@dnd-kit/sortable` (sesuai stack). Juga bisa lewat keyboard (sensor keyboard dnd-kit). ⚠️ Perlu dicek cara memadukannya dengan daftar virtualized untuk playlist besar.
- **Tambah ke playlist**: lihat keputusan 4. Hasilnya ditampilkan lewat toast singkat, misalnya "12 lagu ditambahkan, 3 sudah ada".
- **Hapus folder pustaka**: peringatan (keputusan 1).

**DoD:** urutan tersimpan setelah restart; uji jalan lewat CDP: buat playlist, tambah lagu, drag ubah urutan, restart, urutan sama; putar playlist lalu ubah isinya, dan lagu aktif tidak terputus.

- [x] Uji jalan CDP 2026-12-21 (40 lagu dummy, user data terpisah, mouse/keyboard asli lewat `Input.dispatch*`): 23/23 langkah lolos. Isinya: buat playlist dari sidebar, nama bentrok → pesan di dialog, klik kanan → submenu → 5 lagu masuk berurutan, menu lewat keyboard, lagu dobel → toast "sudah ada", tombol album, drag pegangan (garis tujuan tampil, lagu pindah ke slot yang benar), Alt+↓ (fokus ikut), **restart → urutan sama**, **putar lalu hapus/tambah/ubah urutan → lagu aktif tetap jalan** dan tampilan ikut berubah, tombol X, ganti nama/duplikat/hapus lewat menu ⋯, peringatan hapus folder menyebut playlist.
- Uji ini menemukan satu bug yang sudah diperbaiki: menu belum bisa difokus saat masih `visibility: hidden`, jadi navigasi keyboard di menu klik kanan tidak jalan.
- Antrean belum ikut berubah saat playlist yang sedang diputar diedit; itu tahap 2.3.

Catatan implementasi (beda dari rencana di atas):

- **Drag-and-drop dibuat sendiri**, bukan `@dnd-kit`: pegangan memakai pointer event di `window` + perhitungan slot dari posisi Y (tinggi baris tetap 36 px), dengan gulir otomatis di tepi dan Esc untuk batal. Alasannya: daftar playlist virtual (bisa 20.000 lagu), dan cara ini tidak bergantung pada baris yang sedang dirender. Tidak ada dependensi baru. Keyboard: Alt+↑/↓ di baris.
- **Nama diisi lewat dialog kecil**, bukan input langsung di sidebar. Electron tidak mendukung `window.prompt()`, dan dialog yang sama dipakai untuk "Playlist baru…" dari menu klik kanan dan untuk ganti nama.
- Tombol "Tambah ke playlist" di halaman album ikut hilang bersama tampilan album (2026-12-21); di halaman artis tetap ada.
- **Konfirmasi hapus memakai pop-up bergaya app** (`askConfirm()` di `dialog.ts`), bukan `window.confirm()` bawaan Windows, atas permintaan pengguna (2026-12-21). Dipakai untuk hapus playlist dan hapus folder pustaka. Fokus awal di "Batal", Esc/klik luar = batal, Tab tetap di dalam pop-up. Dicek lewat screenshot di tema terang dan gelap.
- Channel IPC baru: `tracks:reveal` (Buka di Explorer; file tidak ada → NOT_FOUND) dan `library:folderPlaylistUsage` (angka untuk peringatan hapus folder).
- Menu klik kanan berlaku di semua daftar lagu (Lagu, Album, Artis, Playlist), juga lewat tombol Menu / Shift+F10. Klik kanan playlist di sidebar → ganti nama / duplikat / hapus.
- Perubahan tampil langsung (optimistik) lalu disimpan; kalau gagal, tampilan kembali ke data dari main dan muncul toast error.

## 2.5 Pencarian playlist

Menunggu M1. Mengisi slot Playlist di hasil pencarian 1.2.

## 2.6 Ekspor/impor

Sesuai roadmap: `.musicc-playlist.json` (fingerprint + judul/artis/durasi cadangan) dan `.m3u8`. Impor membuat playlist baru; lagu dobel di file impor masuk sekali saja. Detail format ditulis di spec ini sebelum 2.6 dikerjakan.

## 2.7 Sinkron (ditunda)

Lihat keputusan pengguna. Fondasinya tetap format 2.6.

## IPC baru (kontrak diubah dulu, prefix `playlist:*`)

| Channel                  | Request                              | Response                                   |
| ------------------------ | ------------------------------------ | ------------------------------------------ |
| `playlist:list`          | –                                    | `PlaylistRow[]` (id, nama, jumlah, durasi) |
| `playlist:get`           | `{ playlistId }`                     | `{ playlist, tracks: TrackRow[] }`         |
| `playlist:ids`           | `{ playlistId }`                     | `number[]` lagu yang bisa diputar          |
| `playlist:create`        | `{ name, trackIds? }`                | `PlaylistRow`                              |
| `playlist:rename`        | `{ playlistId, name }`               | `PlaylistRow`                              |
| `playlist:delete`        | `{ playlistId }`                     | `void`                                     |
| `playlist:duplicate`     | `{ playlistId }`                     | `PlaylistRow`                              |
| `playlist:addTracks`     | `{ playlistId, trackIds }`           | `{ added, skipped }`                       |
| `playlist:removeTracks`  | `{ playlistId, trackIds }`           | `void`                                     |
| `playlist:reorder`       | `{ playlistId, trackIds }` (lengkap) | `void`                                     |
| Event `playlist:changed` | `{ playlistId, deleted?: true }`     | –                                          |
