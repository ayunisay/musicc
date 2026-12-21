---
name: project-musicc-status
description: 'Where the Musicc roadmap stands, plus the extra features added outside the roadmap (as of 2026-12-17)'
metadata:
  node_type: memory
  type: project
  originSessionId: e1b8275c-dd12-4377-a4f8-f9ff14f0aa04
  modified: 2026-12-17T09:17:49.510Z
---

As of 2026-12-17: stages 0.1–0.7 are done in code and pushed (`75baf1a`). `npm run check` passes with 167 tests.

0.7 checks, all on 2026-12-17:

- Media keys and the Windows overlay: the user checked them by hand and reported no failure.
- Smoke test with 10,091 tracks passed. Scroll p95 was 17 ms (normal) and 21 ms (fast), with no long tasks. Blank rows filled within 40 ms. Covers: 834 thumbnails and 205 placeholders, `covers/` at 1.79 MB.

Added on 2026-12-17 outside the roadmap, at the user's request (commits `9c80cd4`, `e15796c`, `75baf1a`, all made and pushed by the user):

- Manual theme (System / Light / Dark) through `nativeTheme.themeSource` and `settings:getTheme/setTheme`.
- Automatic title tidying: `src/main/scanner/filename.ts` (`tidyTrack`) runs during scan. `services/tidyTitles.ts` handles old tracks once per `TITLE_RULES_VERSION` (now 2). It cleans titles taken from YouTube rips and filenames, and never touches clean tags.
- Lyrics: `lyrics:get` reads `<song>.lrc`, then `<song>.txt`, then embedded tags. There is a lyrics panel (mic button). Romanisation is basic: Hangul fully, Japanese kana only, kanji left as is. The user picked romanisation-only display, with a toggle for the original script. I must never type lyrics myself; the user supplies the .lrc files.
- Icons switched from emoji to `lucide-react`. The app icon is the user's hamster photo, cropped and rounded, in `build/` and `resources/`. The window icon now shows on Windows too.
- Shortcuts on the Desktop and in the Start Menu run `node_modules\electron\dist\electron.exe .` from the project folder. **After code changes, run `npx electron-vite build`**, or the shortcut keeps opening the old build.

On 2026-12-21 the 0.7 DoD was checked off in `docs/specs/M0-0.7-ui.md` (with measurements), 0.7 got its ✅ in `docs/ROADMAP.md`, and the off-roadmap features are recorded in the spec's "Tambahan di luar lingkup" section. For the theme and Play all/Shuffle items only code evidence exists; no run results were recorded.

Still open:

- M2 (playlists) comes next, chosen on 2026-12-21. The plan and decisions are in `docs/specs/M2-playlist.md`: one track at most once per playlist (enforced by PK), unique playlist names, right-click menu for "add to playlist", manual queue edits break the playlist link, removing a library folder warns before tracks leave playlists. Order: 2.1 → 2.2 → 2.3 → 2.4 → 2.6; 2.5 waits for M1; 2.7 sync is deferred. The user asked about Firebase / Google-account sync: song files stay local, and only playlist sync via Google Drive appDataFolder, a chosen folder, or Firebase is an option for 2.7 later.

Progress: 2.1 (migration v2, `5501e3b`) and 2.2 (CRUD service `src/main/services/playlists.ts`, `playlist:*` IPC, `tests/playlists.test.ts`; 200 tests) done on 2026-12-21. Name uniqueness uses `playlistNameKey()` (NFKC + lowercase), not `normalize()`. `removeFolder` compacts affected playlists and returns `changedPlaylistIds`.

2.4 (playlist UI) was done BEFORE 2.3 at the user's request, so they could try it right away (2026-12-21). Its pieces: sidebar list + "+", `PlaylistView` (virtual list, custom pointer drag + Alt+↑/↓, no dnd-kit), right-click menu on every track row (`trackMenu.ts`, `menu.ts`, `ContextMenu.tsx`), name dialog (Electron has no `prompt()`), toast, folder-removal warning, and new IPC `tracks:reveal` + `library:folderPlaylistUsage`. A CDP run test passed 23/23; the script is not in the repo. The user asked why changes didn't show in the app: backend-only stages have no UI, and the app must be fully closed and reopened after a build.

Also on 2026-12-21, at the user's request:

- Native `confirm()` was replaced by a styled pop-up (`askConfirm()` in `dialog.ts`, `Dialogs` in `Overlays.tsx`). The user found the native one ugly.
- The **album UI was removed entirely** (user picked "hapus total" over auto-hiding). Their real library has 14 tracks and 0 albums, because the songs are YouTube rips. The `albums` table, scanner and covers stay, since track covers and artist avatars depend on them. `services/albums.ts` became `services/artists.ts`. For M1, don't build an "Album" search group unless asked.

2.3 (queue follows the playing playlist) done on 2026-12-21: `syncWithSource`/`unlink`/`relabelSource` in `shared/queue.ts`, `source.live` flag, `player.syncPlaylist` listening to `playlist:changed`; 214 tests; CDP run test 13/13. With shuffle off, the queue becomes exactly the playlist order (deviation from the spec's "history stays", so no track gets lost).

Favorit (off-roadmap, user picked it before 2.6) done on 2026-12-21: migration v3 `favorites` table, `favorites:*` IPC, ❤ in rows / now playing / context menu, "Disukai" view, queue source kind `liked` with live sync. 221 tests; CDP run test 15/15. Spec: `docs/specs/favorit.md`.

**How to apply:** when the user says "lanjut", the next M2 stage is 2.6 (export/import `.musicc-playlist.json` / `.m3u8`, match by fingerprint) following the spec. Also offered: Favorit (❤ + auto playlist), M1 search. After every code change, rebuild for the shortcut.

Decisions for 0.7: theme follows the system by default with a manual override, sidebar + content layout, small cover thumbnails. Cross-device support is limited to options A and B, done through playlist export/import keyed by fingerprint (2.6/2.7).
