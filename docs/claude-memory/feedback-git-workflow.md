---
name: feedback-git-workflow
description: 'Commit only on request, and check git state first because the user also commits and pushes on their own'
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9e26cbe2-ded7-4aa1-8a04-6649f9ed2f4f
  modified: 2026-12-16T08:41:53.164Z
---

Commit only when the user asks ("commit", "lanjut commit"), and ask before each commit. Commit messages are in Indonesian and end with the Co-Authored-By line.

The user also commits and pushes on their own. Example: they committed the 0.7 work-in-progress and pushed it to origin before asking me to push.

**Why:** if I assume the tree is still uncommitted or unpushed, I end up proposing duplicate commits or pushes.
**How to apply:** before any commit or push, run `git status`, `git log -3` and `git ls-remote origin` to see the real state. Remote details are in [[reference-github-remote]].
