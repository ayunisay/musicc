---
name: reference-smoke-testing
description: 'How Musicc gets smoke-tested end to end in real Electron, driven over the Chrome DevTools Protocol'
metadata:
  node_type: memory
  type: reference
  originSessionId: 9e26cbe2-ded7-4aa1-8a04-6649f9ed2f4f
  modified: 2026-12-16T08:42:00.385Z
---

The method used for stages 0.4–0.6. The scripts live only in the session scratchpad, which gets cleared, so this is how to rebuild them:

1. `npx electron-vite build`, then optionally `npm run gen:library -- <dir> --count 10000`.
2. Launch `node_modules/electron/dist/electron.exe . --user-data-dir=<isolated dir> --remote-debugging-port=<port>`. The isolated dir keeps the test away from the user's own `%APPDATA%\musicc` and any Electron instance they have running.
3. Wait for `library.db`, insert into `library_folders (path, added_at)` with better-sqlite3, kill the app, and relaunch. The startup scan then picks up the folder, because `library:addFolder` opens a dialog that can't be automated.
4. Connect to `http://127.0.0.1:<port>/json/list` and open the page WebSocket. Use `Runtime.evaluate` with `awaitPromise`, `returnByValue` and `userGesture: true`, and retry when the execution context is lost.
5. Kill only your own PID: `taskkill /PID <pid> /T /F`.

Run the script from the project root (copy it in as `*.tmp.mts`, delete it afterwards) with `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON`.

For the theme check, use CDP `Emulation.setEmulatedMedia` with the `prefers-color-scheme` feature.

Pitfalls found in the M2 2.4 run (2026-12-21):

- For real clicks, drags and keys use `Input.dispatchMouseEvent` / `Input.dispatchKeyEvent` / `Input.insertText`. Right button needs `buttons: 2` on press. Enter needs `type: 'keyDown'` with `text: '\r'`, or forms don't submit. `modifiers: 1` = Alt.
- `returnByValue` can't return a DOM element (the value comes back empty), so wait on `!!document.querySelector(...)`.
- Accept or dismiss `confirm()` through `Page.javascriptDialogOpening` + `Page.handleJavaScriptDialog`.

Used by [[project-musicc-status]].
