// Migrasi skema. ATURAN: migrasi yang sudah di-merge TIDAK PERNAH diubah — selalu tambah migrasi baru.
// Versi harus berurutan mulai 1. Rasional desain: docs/specs/M0-fondasi-0.1-0.2.md

export interface Migration {
  version: number
  name: string
  up: string
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'init',
    up: /* sql */ `
      CREATE TABLE library_folders (
        id              INTEGER PRIMARY KEY,
        path            TEXT    NOT NULL UNIQUE,
        added_at        INTEGER NOT NULL,
        last_scanned_at INTEGER
      );

      CREATE TABLE artists (
        id        INTEGER PRIMARY KEY,
        name      TEXT NOT NULL,
        name_norm TEXT NOT NULL UNIQUE
      );
      -- Sentinel: lagu/album tanpa artis menunjuk ke sini (bukan NULL).
      INSERT INTO artists (id, name, name_norm) VALUES (1, 'Unknown Artist', '');

      CREATE TABLE albums (
        id              INTEGER PRIMARY KEY,
        title           TEXT    NOT NULL,
        title_norm      TEXT    NOT NULL,
        album_artist_id INTEGER NOT NULL DEFAULT 1 REFERENCES artists(id),
        year            INTEGER,
        cover_path      TEXT,
        UNIQUE (title_norm, album_artist_id)
      );

      CREATE TABLE tracks (
        id            INTEGER PRIMARY KEY,
        fingerprint   TEXT    NOT NULL,
        folder_id     INTEGER NOT NULL REFERENCES library_folders(id) ON DELETE CASCADE,
        path          TEXT    NOT NULL UNIQUE,
        file_name     TEXT    NOT NULL,
        file_size     INTEGER NOT NULL,
        file_mtime    INTEGER NOT NULL,
        title         TEXT    NOT NULL,
        artist_id     INTEGER NOT NULL DEFAULT 1 REFERENCES artists(id),
        album_id      INTEGER REFERENCES albums(id) ON DELETE SET NULL,
        genre         TEXT,
        track_no      INTEGER,
        disc_no       INTEGER,
        year          INTEGER,
        duration_ms   INTEGER,
        codec         TEXT,
        sample_rate   INTEGER,
        bitrate       INTEGER,
        status        TEXT    NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'missing', 'error')),
        missing_since INTEGER,
        added_at      INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL
      );

      CREATE INDEX idx_tracks_fingerprint ON tracks(fingerprint);
      CREATE INDEX idx_tracks_folder      ON tracks(folder_id);
      CREATE INDEX idx_tracks_artist      ON tracks(artist_id);
      CREATE INDEX idx_tracks_album       ON tracks(album_id, disc_no, track_no);
      CREATE INDEX idx_tracks_status      ON tracks(status);

      CREATE TABLE settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `
  },
  {
    // M2 tahap 2.1 — rasional: docs/specs/M2-playlist.md
    version: 2,
    name: 'playlists',
    up: /* sql */ `
      CREATE TABLE playlists (
        id         INTEGER PRIMARY KEY,
        name       TEXT    NOT NULL,
        name_norm  TEXT    NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- Satu lagu hanya sekali per playlist → (playlist_id, track_id) jadi kunci.
      -- position 0..n-1 tanpa celah dijaga layanan; sengaja tidak UNIQUE supaya reorder mudah.
      CREATE TABLE playlist_tracks (
        playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
        track_id    INTEGER NOT NULL REFERENCES tracks(id)    ON DELETE CASCADE,
        position    INTEGER NOT NULL,
        added_at    INTEGER NOT NULL,
        PRIMARY KEY (playlist_id, track_id)
      ) WITHOUT ROWID;

      CREATE INDEX idx_playlist_tracks_order ON playlist_tracks(playlist_id, position);
      CREATE INDEX idx_playlist_tracks_track ON playlist_tracks(track_id);
    `
  },
  {
    // Favorit (di luar roadmap, 2026-12-21) — rasional: docs/specs/favorit.md
    version: 3,
    name: 'favorites',
    up: /* sql */ `
      CREATE TABLE favorites (
        track_id INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
        added_at INTEGER NOT NULL
      );
      CREATE INDEX idx_favorites_added ON favorites(added_at);
    `
  },
  {
    // Normalisasi volume (di luar roadmap) — docs/specs/normalisasi-volume.md
    // loudness_ver NULL = belum dianalisis; ver terisi tapi lufs NULL = gagal / hening.
    version: 4,
    name: 'loudness',
    up: /* sql */ `
      ALTER TABLE tracks ADD COLUMN loudness_lufs REAL;
      ALTER TABLE tracks ADD COLUMN loudness_peak REAL;
      ALTER TABLE tracks ADD COLUMN loudness_ver  INTEGER;
      CREATE INDEX idx_tracks_loudness_ver ON tracks(loudness_ver);
    `
  },
  {
    // Lagu dobel (di luar roadmap) — docs/specs/lagu-dobel.md
    // Pasangan yang ditandai "Bukan dobel", disimpan per fingerprint (tetap berlaku walau file
    // dipindah atau tag-nya diedit). fp_a < fp_b supaya satu pasangan hanya punya satu baris.
    version: 5,
    name: 'duplicate_ignores',
    up: /* sql */ `
      CREATE TABLE duplicate_ignores (
        fp_a       TEXT    NOT NULL,
        fp_b       TEXT    NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (fp_a, fp_b),
        CHECK (fp_a < fp_b)
      ) WITHOUT ROWID;
    `
  },
  {
    // Riwayat putar untuk Rekap (di luar roadmap) — docs/specs/rekap.md
    // Per fingerprint, tanpa foreign key: riwayat tetap ada walau lagunya keluar dari pustaka.
    // title/artist = catatan saat diputar, dipakai bila lagunya sudah tidak ada.
    version: 6,
    name: 'plays',
    up: /* sql */ `
      CREATE TABLE plays (
        id          INTEGER PRIMARY KEY,
        fingerprint TEXT    NOT NULL,
        title       TEXT    NOT NULL,
        artist      TEXT    NOT NULL,
        started_at  INTEGER NOT NULL,
        listened_ms INTEGER NOT NULL
      );
      CREATE INDEX idx_plays_started     ON plays(started_at);
      CREATE INDEX idx_plays_fingerprint ON plays(fingerprint);
    `
  }
]
