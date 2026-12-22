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
- (Until 2026-12-21) shortcuts ran `electron.exe .` from the project folder; replaced by the installed app (see M4 below).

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

M4 (release) started 2026-12-21, user picked it after Favorit: one-click NSIS per-user installer, auto-update via GitHub Releases (`ayunisay/musicc`, electron-updater), old dev shortcuts to be deleted once the installed app works. `npm run build:win` → `dist/`; installer 114 MB; packaged app passed a CDP run test. Single-instance lock added. `postinstall` is now only `install-electron` (the rebuild step needed Python and is unnecessary). Release steps in `docs/specs/M4-rilis.md`; Never run `asar extract-file` from the project root: it overwrote `package.json` once. **Installed on 2026-12-21** (silent `/S`) to `%LOCALAPPDATA%\Programs\musicc`; the old dev shortcuts were deleted, and the Desktop/Start Menu "Musicc" shortcuts now open the installed 1.0.0. So `npx electron-vite build` no longer reaches the user: to let them try changes, bump `version`, `npm run build:win`, and reinstall (or publish a release so auto-update picks it up). `npm run dev` is for quick checks. Release `v1.0.0` was published on GitHub on 2026-12-21 (I pushed the tag `v1.0.0` → `43723c4`; the user uploads the three files from `dist/` by hand, and once picked an unrelated zip by mistake, so verify assets via the public API afterwards). From 2026-12-21 releases go through GitHub Actions (`.github/workflows/rilis.yml`): bump `version`, commit, push, then push tag `v<versi>` matching it; the workflow runs check, builds with `--publish never`, then `gh release create` uploads the three files. v1.0.1 (`0666d68`) was the first Actions release: it passed, but the old `--publish always` step created TWO v1.0.1 releases with the files split; fixed by switching to `gh` (`release:win` script removed). The user deleted both duplicates; I moved tag `v1.0.1` to `7236c91` and the fixed workflow re-published one clean v1.0.1 (verified: 3 assets, Latest). The real auto-update flow is verified: the installed 1.0.0 updated itself to 1.0.1 on 2026-12-21 (exe 1.0.1.0).

Volume normalization (off-roadmap) started 2026-12-22, user picked it after M4 (they declined custom covers because their songs come from YouTube). Plan and approved decisions in `docs/specs/normalisasi-volume.md`: analyze each track once (BS.1770 LUFS + sample peak), store as columns on `tracks`, GainNode at playback; default on, target −14 LUFS, boost max +6 dB and not past −1 dBFS peak, ReplayGain tags ignored, decode in renderer via `decodeAudioData` + Web Worker. Steps N1–N5; N1 (`src/shared/loudness.ts`, `tests/loudness.test.ts`, 237 tests) and N2 (migration v4 `tracks.loudness_lufs/peak/ver`, `services/loudness.ts`, `loudness:*` + `settings:get/setNormalize` IPC, scanner drops results only when the audio fingerprint changes; 249 tests) and N3 (renderer `audio/analyzer.ts` + `loudness.ts`, time-sliced on the renderer thread with no Web Worker, CSP `connect-src musicc-media:` added; 259 tests; built-app run: WAV −10/−30 dBFS measured −9.99/−29.99 LUFS, a real YouTube-rip MP3 −5.64 LUFS) and N4 (engine `norm` GainNode set inside the queued `load()`, `data-gain` debug attribute on the audio element, Settings "Pemutaran" toggle + progress; CDP run 8/8) done 2026-12-22. Released as v1.0.2 on 2026-12-22 (`ccee53b`, tag `v1.0.2`; the fixed workflow produced one clean release with 3 assets, Latest). On the user's laptop 1.0.2 analysis stalled whenever the Musicc window was not in front (resumed instantly when brought forward); all 14 tracks got analyzed (−5 to −14.5 LUFS, mostly turned down 5–9 dB). Fix in 1.0.3: `backgroundThrottling: false`, 90 s per-track timeout, retry after 5 min (max 3 per session), console warnings; the stall could not be reproduced in an isolated test (minimizing does not hide the page).

The user installed 1.0.3 (exe 1.0.3.0, checked 2026-12-22). Tray icon (off-roadmap, user picked it from the comfort list on 2026-12-22) done in code, not yet committed or released: `src/main/tray.ts` + `trayMenu.ts` + `services/tray.ts`, `src/renderer/src/trayBridge.ts`, IPC `tray:setPlayback`, `settings:get/setCloseToTray`, event `player:command`; X hides to tray by default (Settings → Jendela can switch to "Tutup Musicc"), one-time Windows balloon. Also fixed an old bug: `app.quit()` with a window still open never exited (the second `app.quit()` in `will-quit` was ignored; now deferred with `setTimeout`). 269 tests; built-app run 19/19; tray icon look not yet checked by eye. Spec: `docs/specs/tray.md`. Testing tip: with `--inspect`, Node waits for a connected debugger before exiting, so disconnect it before quitting.

**How to apply:** next for the tray, ask to commit, then release as 1.0.4 and have the user check the icon and right-click menu by eye. Remaining comfort list (numbered as shown to the user): 2 taskbar thumbnail buttons, 3 sleep timer, 4 start with Windows, 5 drag folder in, 6 global shortcut, 7 M1 search, 8 M2 2.6 export/import (`.musicc-playlist.json` / `.m3u8`, match by fingerprint), 9 play history/stats, 10 duplicate detection, 11 M3 equalizer, 12 backup, 13 error log. Still worth asking whether normalization sounds right. After code changes, the user only sees them after a new installer or release (see M4).

Decisions for 0.7: theme follows the system by default with a manual override, sidebar + content layout, small cover thumbnails. Cross-device support is limited to options A and B, done through playlist export/import keyed by fingerprint (2.6/2.7).
