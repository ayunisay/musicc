---
name: project-musicc-status
description: "Where the Musicc roadmap stands, including what stage 0.7 has not verified yet (as of 2026-12-17)"
metadata:
  node_type: memory
  type: project
  originSessionId: 9e26cbe2-ded7-4aa1-8a04-6649f9ed2f4f
  modified: 2026-12-17T06:34:51.545Z
---

As of 2026-12-16: stages 0.1–0.6 are done and verified, including Electron smoke tests. Stage 0.7 (basic UI) code is committed and pushed as `64fbd7e`. The user made that commit themselves, with an English message. `npm run check` passes with 138 tests, but **0.7 has NOT been smoke-tested in the real app yet.** Commit `0861513` (2026-12-16) added `docs/claude-memory/` and `CLAUDE.md` so work can continue on another computer.

Done for 0.7:
- 2026-12-17: the user checked media keys and the Windows media overlay by hand against a 9-point checklist and answered "udah lanjut" without reporting any failure. So it passed, though they didn't list results point by point.

Still open for 0.7:
- Smoke test with a 10k-track library: scroll smoothness (frame times and long tasks), light/dark theme, covers vs placeholder, size of the `covers/` folder. The user cares about token cost, so offer a slimmed-down version (for example, scroll only).
- Mark the DoD in `docs/specs/M0-0.7-ui.md` and update `docs/ROADMAP.md`, after the smoke test.

**Why:** the user said "stop" before the smoke test ran.
**How to apply:** when the user says "lanjut", start with the 0.7 smoke test (method in [[reference-smoke-testing]]), then move to M1 (search).

Decisions the user made for 0.7: theme follows the system, sidebar + content layout, small cover thumbnails. Cross-device support is limited to options A and B (move to a new laptop, same playlists on several laptops), done through playlist export/import keyed by fingerprint (roadmap stages 2.6/2.7).
