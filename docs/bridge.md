# How the screens talk to the Mac

The UI (`app/`, plain ES modules) never knows whether it runs in the Mac app or in a browser during development. It imports `app/js/bridge.js`, which picks native or dev by testing `window.webkit?.messageHandlers?.tonewright`.

Transport
- Native: `window.webkit.messageHandlers.tonewright.postMessage({op, args})` returns a promise (WKScriptMessageHandlerWithReply). The reply is a JSON-compatible value, or the promise rejects with a plain-language message.
- Dev: `POST /api/<op>` with the args as JSON. 200 gives the value as JSON; otherwise `{error}`.

Operations (args -> reply)
- `catalog {}` -> `{hxVersion, files, controls}`, exactly the shape `readCatalog()` in `dev/catalog.mjs` returns. Read from the installed HX Edit (`/Applications/Line6/HX Edit.app/Contents/Resources`; see `HX`). Missing: reject "HX Edit is not installed. Install it from line6.com, then open Tonewright again."
- `rigsList {}` -> array of rig JSON: bundled `app/rigs/*.json` plus the user's saved rigs. A saved rig with the same `id` replaces the bundled one. Unreadable files are skipped.
- `rigSave {rig}` -> `{ok:true}`. Written to `<id>.json` in the user's rigs folder. `id` must match `^[a-z0-9-]{1,80}$`.
- `rigDelete {id}` -> `{ok:true}`. Only from the user's folder, moved to the Trash natively.
- `saveFile {name, base64}` -> `{saved:true, path}` or `{saved:false}` if cancelled. Native: NSSavePanel, default folder Downloads, extension kept. Dev: the browser downloads the file inside bridge.js, no server call.
- `openInHxEdit {path}` -> `{ok:true}`. Native only, and only for a `.hlx` path that `saveFile` returned in this run. Opens with bundle id `com.line6.hxedit`. Dev rejects "Open the saved file in HX Edit."
- `copy {text}` -> `{ok:true}`. Native: NSPasteboard. Dev: navigator.clipboard.
- `openUrl {url}` -> `{ok:true}`. http/https only, in the default browser.
- `httpJson {url}` -> parsed JSON. GET, https only, hosts exactly: itunes.apple.com, www.youtube.com (path /oembed), open.spotify.com (path /oembed). Redirects to other hosts are refused. 15 s timeout, 2 MB limit.
- `keyStatus {}` -> `{hasKey}`. `keySet {}` -> `{hasKey}`: native shows its own window with a secure field and stores the key in the login Keychain (service `app.tonewright.claude`). `keyClear {}` -> `{hasKey:false}`. The key never reaches the web page, a log or a file. Dev: hasKey is true only with `TONEWRIGHT_FAKE_CLAUDE=1`; keySet rejects "Add a key in the Mac app."
- `claude {id, body}` -> `{status, error?}` once the stream ends. POST https://api.anthropic.com/v1/messages with headers `content-type: application/json`, `x-api-key`, `anthropic-version: 2026-10-21`. While it runs, each server-sent `data:` payload goes to the page in order as `window.__claudeEvent(id, eventObject)`. Non-200: `error` is the API's `error.message`. No data for 5 minutes ends it. `claudeStop {id}` cancels.
  Dev: with `TONEWRIGHT_FAKE_CLAUDE=1`, POST /api/claude answers as text/event-stream using `fakeClaude` from `dev/fake-claude.mjs` with the Brewster rig and a 700 ms delay. Dev never calls the real API.

`app/js/bridge.js` exports
`isNative`, `catalog()`, `rigsList()`, `rigSave(rig)`, `rigDelete(id)`, `saveFile(name, data)` (string or Uint8Array), `openInHxEdit(path)`, `copy(text)`, `openUrl(url)`, `httpJson(url)`, `keyStatus()`, `keySet()`, `keyClear()`, and `claude(body, onEvent, {signal})`, which matches what `research()` in `app/js/research.js` expects: it resolves when the stream ends, calls `onEvent(event)` for each event in order, rejects with a plain-language Error for non-200 (401: "That Claude key was not accepted. Check it in the key window."; 429: "Claude is busy or your limit was reached. Wait a minute and try again."), and an error thrown by `onEvent` rejects the promise and stops the stream.
