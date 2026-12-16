# Musicc: catatan untuk Claude Code

Pemutar musik offline (Electron + TypeScript + SQLite + React). Rencana dan status ada di
`docs/ROADMAP.md`, keputusan per tahap di `docs/specs/`. Jawab dalam bahasa Indonesia.

## Memori dari sesi sebelumnya

Memori Claude disalin ke repo supaya bisa dilanjutkan di komputer lain. Baca dulu di awal sesi:

@docs/claude-memory/MEMORY.md
@docs/claude-memory/user-profile.md
@docs/claude-memory/project-musicc-status.md
@docs/claude-memory/feedback-git-workflow.md
@docs/claude-memory/reference-github-remote.md
@docs/claude-memory/reference-smoke-testing.md

Kalau folder memori Claude Code di komputer ini masih kosong, salin file-file di
`docs/claude-memory/` ke folder itu. Kalau memori diperbarui, salin juga ke `docs/claude-memory/`
supaya ikut ter-push.

## Perintah

- `npm run dev`: jalankan app
- `npm run check`: typecheck + lint + tes (wajib hijau sebelum commit)
- `npm run gen:library -- <folder> --count 5000`: pustaka dummy untuk uji
