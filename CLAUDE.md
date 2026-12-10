# Stub: notes for Claude

Read this first. README.md explains the product and code; this file is the working status.

**Keep it current:** every change you commit must update "Status" and "Recent changes" below in the same commit.

## Working rules

- Commit and push after each step. The owner says "commit push and merge" to mean: branch, PR, merge into `main`.
- No attribution lines in commits or PRs.
- Ask before adding any dependency over ~50 KB.
- Never commit signing keys (`*.jks`, `*.keystore`, `keystore.properties` are ignored).
- Commit only after the checks pass: `npm test`, `npm run check`, `npm run test:e2e`, and `cd android && ./gradlew testDebugUnitTest assembleDebug`.
- Build env on this PC (Windows): JDK 21 and the SDK in `%LOCALAPPDATA%\Android\Sdk`. Set `ANDROID_HOME` to it and `JAVA_TOOL_OPTIONS=-Djavax.net.ssl.trustStoreType=Windows-ROOT`.
- After a native or web change, run `npm run build && npx cap sync android`, then `assembleDebug`. Copy the APK to `Stub-debug.apk` in the repo root (git-ignored) and send it to the owner. It installs over the old app because it uses the same debug key from this PC.
- Pushing to `main` deploys the website to https://stub-black.vercel.app (Vercel, git-connected).

## Status (2026-12-10)

Engineering skills use GitHub Issues with the default triage labels.

Works on real devices (confirmed by the owner):
- QR pairing (Send/Receive, WebRTC) on a shared Wi-Fi.
- Phone app + laptop through **Connect another device** (WebSocket relay via the phone's server): on a shared Wi-Fi and on the phone's own regular hotspot.

Not yet confirmed on hardware:
- 6-character short codes (`api/pair.ts`, `src/pairing/shortcode.ts`): laptop to laptop and laptop to APK. Covered by e2e with a faked API; the live endpoint was checked with curl on the deployment.
- Stub's **Make a hotspot**. It now starts a regular local-only hotspot first, because Windows refuses `DIRECT-` Wi-Fi Direct networks. The owner hit that error before the change.
- NFC tap-to-pair, Wi-Fi Direct, background transfers over 1 GB.
- Bug-audit fixes #10–#19 and #23–#29 (covered by unit, JVM and e2e tests). These still need a device check: #14 (a failed hotspot switch clears the stale Wi-Fi QR and address), #15 (no partial file left in Download/Stub when the final save fails), #16 (the transfer notification clears after a tiny file; the hotspot notification stays), #28 (a hotspot started after Back is stopped) and #29 (a duplicate download shows its real "name (1)").

Open questions / ideas not started:
- `/api/pair` has no rate limit. If abuse shows up, add a Vercel Firewall rate-limit rule on `/api/pair` (no code needed).
- If a laptop can't see the local-only hotspot, the phone may have put it on 6 GHz. Ask for the band shown on the phone.
- APK updates are manual (install over the old one). Options discussed but not chosen: an in-app "update available" check, live web-code updates, or Play internal testing.
- versionCode is still 1 in `android/app/build.gradle`.

## Recent changes (newest first)

- Bug-audit round 2 fixes (issues #23–#29):
  - #23: a cancel that crosses the start of that file gets an abort back from the sender (`Peer.receive` 'cancel'). `startIncoming` drops any file still open.
  - #24: a file the sender can no longer read fails as "Couldn't read this file" and aborts the receiver (`Peer.pump`).
  - #25: a late "ok" beats the sender's own cancel during Checking. An abort or restart for a file the receiver already verified is answered with "ok".
  - #26: `Offer.cancel` clears the connect timer (`attempt.abort`). `SendFlow` ignores failures after leaving.
  - #27: `RemotePair` closes a relay link that arrives after leaving the screen.
  - #28: `HostFlow.makeHotspot` stops a hotspot that came up after leaving the screen.
  - #29: "Saved to" shows the name MediaStore actually stored (`StubFilesPlugin.storedName`).
  - Review follow-ups:
    - A late hotspot is stopped only if no network was started or joined since (`wifiEpoch` in `hotspot.ts`).
    - A receiver's own cancel can't be reopened by a crossing start (`Peer.cancelledHere`).
    - Short codes:
      - Requests time out after 8 s, and polling slows to 4 s after a minute.
      - Codes are no longer deleted on read.
      - A reply that came through the website fails to the error screen, since there's nothing to rescan.
      - The API returns 502 (logged) for store errors other than "already exists".
    - `api/` is now type-checked and tested (`tests/pair-api.test.ts`).

- Short codes: Send shows a 6-character code under the QR. The other device types it on Home (**Got a code from another device?**) or on Receive, and the offer and answer swap through `/api/pair` (Vercel function + private Blob store `stub-pairing`, plain REST, no SDK). Offline, the code is hidden. `.env.http` points e2e at a dead port; tests fake the API.

- Bug-audit fixes (issues #10–#19):
  - #10: a chunk the receiver can't save fails the transfer on both sides (`Peer.chunk`). Before, both sides showed Verified with bytes missing.
  - #11: Retry on a file cancelled before the receiver accepted it sends a fresh offer (`Peer.reoffer`), instead of hanging on Checking.
  - #12: web updates wait until Home or the problem screen (`registerType: 'prompt'`, an `$effect` in `App.svelte`), so a new version never reloads a live transfer. Covered by `e2e/sw-update.spec.ts`.
  - #13: the phone relay lets the token holder reconnect if its socket drops before any frame crosses (`StubHostServer` `awaitPeer`/`forward`/`endSide`). The phone is told about the guest only once. The session counts as relayed only after a data frame is written to the current other end, so a close frame, or a failed first write to a dead socket, doesn't lock out the reconnect. A frame from a socket that was replaced mid-write doesn't count either.
  - #14: a failed hotspot switch clears the dead network's QR and refreshes the addresses (`HostFlow.makeHotspot`).
  - #15: a failed final save deletes the partial file (`StubFilesPlugin.discard`; `Peer.endIncoming` aborts the sink).
  - #16: `TransferService.hold` marks the service running at once, so a release right after it isn't dropped. A release stops the service with `stopSelf(startId)`.
  - #17: batch ids are unique within a session (`Peer.newBatchId`).
  - #18: one unreadable file in an Android share no longer loses the rest (`takeShared` returns `{ files, failed }`). An HTTP error response counts as a failed file, not as its contents.
  - #19: a failed WebRTC answer or offer setup closes its connection and timer at once (`opened()` returns `abort`).
- Committed `AGENTS.md` (Codex copy of this file, kept in sync) and the bug-audit handoffs in `agent-handoffs/`.
- Configured the engineering skills to use GitHub Issues, default triage labels, and a single-context domain layout.
- Home: 8 px clearance between the "Got a code from a phone?" form and the numbered steps (`.steps` margin-top). Bottom page padding on phones drops to 16 px so the page still fits one screen.
- Ponytail audit cleanup: removed the unused `workbox-window` dependency, and dropped `export` from symbols only used inside their own file (`FRAME_SIZE`, `fingerprintOf`, `unpack`, `toBase64Url`, `SinkResult`, `FileMeta`).
- Home fits one screen on phones (390x844, 412x915) and tablets with no scroll: headline clamp min 2.2rem, pass min row 12rem, and tighter spacing under 54rem tall (`Home.svelte`). Very small phones (360x640) still scroll, since their content is taller than the screen.
- Header logo: the ticket icon (`/icon.svg`) sits beside the "Stub" wordmark in the Home and Bar headers (`.mark` in `Home.svelte` and `Bar.svelte`).
- Home steps (1-2-3 list): body text uses the system sans stack instead of Fraunces (`.steps li` in `Home.svelte`). No new font file.
- Favicon: removed the beige background `<rect>` from `public/icon.svg` so the tab icon is transparent. The PNG icons (apple-touch, PWA) keep their background.
- Home ticket: 16 px gap between the Send/Receive ticket and the bottom of the page (`margin-bottom` on `.pass` in `Home.svelte`).
- Serif type: Fraunces (variable, self-hosted `fraunces-wght.woff2`, OFL) for headings and body, replacing Archivo. DM Mono stays for codes and numbers. Archivo file removed. Splash wordmark uses Fraunces too.
- Smooth animations:
  - Staggered section entrance (`main > *` in `app.css`), held by the `.splashing` class until the loading ticket tears.
  - Tickets print in (`issue`), and the VOID stamp lands.
  - Expandable sections (`<details>`) ease open (`interpolate-size`).
  - Buttons lift on hover.
- Theme switch on Home: Auto / Light / Dark.
  - The choice is saved in `localStorage` as `stub-theme` and applied before first paint by the inline script in `index.html`.
  - It switches with a circular View Transition reveal (`src/ui/theme.ts`).
  - CSS: dark tokens under `:root:not([data-theme='light'])` (media query) and `:root[data-theme='dark']`.
  - Also fixed a 3 px page overflow at 360 px (the Home grids now use `minmax(0, 1fr)`).
- Loading screen: a ticket prints (wordmark + 10-step gauge), then tears away. It's about 2 s, inline in `index.html` (`#splash`), and `main.ts` tears it at 1.6 s.
- Front-end polish:
  - The file queue no longer widens the page on phones (the stamp sits inside the ticket's top section).
  - The repeated "Verified" line is hidden (it stays for screen readers).
  - The header shows a live dot and a labelled code.
  - Each screen slides in.
  - Centred hint text stays centred.
  - Troubleshooting IPs no longer split mid-number.
- `README` + this file: documented the relay fixes, the hotspot order and how APK updates work.
- `34f0079` Make a hotspot: local-only hotspot first, Wi-Fi Direct as fallback; switch buttons both ways (`hotspot.ts` `switchHotspot`, `HostFlow.svelte`).
- `6316d75` Phone shows the 6-digit code only after the guest's WebSocket opens (`StubHostServer.relay` calls `pairing.guest`, not `pair`).
- `085a2c3` Phone codes list only Wi-Fi/hotspot/USB interfaces (an allowlist in `StubHostPlugin.addresses`). The guest retries the relay socket 3 times with a distinct error.
- `c66b0fa` WebSocket relay through the phone, because WebView WebRTC can't use networks the phone broadcasts.

## Mandatory agent handoff

Before every implementation or review delegation, the lead/planner must:

- Create a separate, task-specific `agent-handoffs/<task-slug>.md` in this project. Keep it concise and self-contained: goal, acceptance criteria, relevant files and constraints, expected deliverable, and reporting format.
- Delegate with the handoff path and a short prompt. Do not pass the planner conversation, unrelated history, full logs, or broad repository summaries. Tell the worker to read the handoff and inspect only relevant project files.
- Give the reviewer the same handoff and current diff; request findings with severity and file/line references, without editing.
- Use separate handoffs for concurrent tasks, and make each handoff accessible to agents using separate checkouts.

## Agent skills

### Issue tracker

Stub uses GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

Stub uses the default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Stub uses a single-context layout. See `docs/agents/domain.md`.
