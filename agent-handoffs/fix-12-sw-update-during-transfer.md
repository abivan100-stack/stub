# Fix #12: keep live transfers running through web updates

GitHub issue: abivan100-stack/stub#12 (`gh issue view 12 -R abivan100-stack/stub`).

## Root cause
`vite.config.ts` uses `VitePWA({ registerType: 'autoUpdate' })`, and `src/App.svelte` calls `registerSW({ immediate: true, ... })` from `virtual:pwa-register`. In autoUpdate mode the new service worker skips waiting, claims clients, and the registration helper reloads the page when it activates. The reload destroys the WebRTC/WebSocket link and any live transfer.

## Fix
- `vite.config.ts`: `registerType: 'prompt'` (keep everything else, including the workbox precache config, so offline still works).
- `src/App.svelte`: `const updateSW = registerSW({ immediate: true, onOfflineReady: ..., onNeedRefresh: () => (updateReady = true) })` (only when `!native`, as now). Add `let updateReady = $state(false)` and an `$effect` that calls `updateSW(true)` only when `updateReady && (view === 'home' || view === 'problem')`. The pairing screens (send/receive/host/remote/verify/transfer) must never reload.
- No UI prompt needed.

## Acceptance criteria
- A Playwright test in `e2e/` that proves: with an active pairing/transfer, a new service worker version does not reload the page and the transfer completes; after returning home the new version takes over; an offline reload still loads the app. Build two versions (e.g. `vite build` into two out dirs, or rebuild after changing a marker) and serve them with `vite preview` on a DEDICATED port (e.g. 4180) started by the test itself, NOT the shared 5174 dev server. Look at `e2e/transfer.spec.ts` for how two pages pair.
- If a full two-version e2e proves infeasible, say so explicitly in your report and give the strongest automated check you did manage plus the exact manual steps; do not fake a passing test.
- `npm test`, `npm run check` pass. `npm run build` succeeds.

## Scope / constraints
- Touch `vite.config.ts`, `src/App.svelte`, and new/changed files under `e2e/` only. Do NOT edit CLAUDE.md, AGENTS.md or README.
- No new dependencies.
- Other agents edit `src/App.svelte` for #18 (the `collectShared` block). Keep your change to the registerSW lines and one new `$effect`.

## Checks
`npm ci` if needed; `npm test`, `npm run check`, `npm run build`, and only your own Playwright spec (`npx playwright test e2e/<your-spec>`), which must not depend on port 5174. Do NOT run the whole `npm run test:e2e` or Gradle.

## Deliverable
Branch `fix-12-sw-update-during-transfer`, one commit (`Keep live transfers running through web updates (#12)`, no attribution lines), pushed. Do NOT open a PR or merge.

## Report
Branch, SHA, files, what the e2e proves (or exactly why not), command results, anything not done.
