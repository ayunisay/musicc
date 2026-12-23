---
name: project-musicc-status
description: "Where the Musicc roadmap stands, plus the extra features added outside the roadmap (as of 2026-12-17)"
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
- 2026-12-17: the user wanted a standalone app. `npm run build:win` produces `dist/musicc-1.0.0-setup.exe` (NSIS one-click, per-user, about 126 MB, unsigned). The packaged app was checked: it launches and creates `library.db`. Once installed, the installer's shortcuts replace the dev shortcuts; rebuild and reinstall after code changes.

Still open:
- Mark the DoD in `docs/specs/M0-0.7-ui.md` and update `docs/ROADMAP.md`. Lyrics and title tidying are not on the roadmap yet.
- The user asked about playlists (M2). I proposed doing M2 (2.1–2.4) before M1, since only 2.5 depends on search. They have not decided yet.

**How to apply:** when the user says "lanjut", confirm whether to do M2 or M1 first. After every code change, rebuild for the shortcut.

Decisions for 0.7: theme follows the system by default with a manual override, sidebar + content layout, small cover thumbnails. Cross-device support is limited to options A and B, done through playlist export/import keyed by fingerprint (2.6/2.7).
