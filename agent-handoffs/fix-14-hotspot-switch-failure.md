# Fix #14: refresh connection details after a failed hotspot switch

GitHub issue: abivan100-stack/stub#14 (`gh issue view 14 -R abivan100-stack/stub`).

## Root cause
`src/pairing/hotspot.ts` `switchHotspot()` stops the running network, then starts the other kind. If the start fails, `src/ui/HostFlow.svelte` `makeHotspot()` (~line 85) only sets `hotspotProblem`; `hotspot` keeps the dead network's credentials (its Wi-Fi QR stays on screen) and `addresses` keeps the old IP, so the connect QR/code/address are stale.

## Fix
In `makeHotspot()`'s catch: set `hotspot = null` and refresh `addresses = await hostAddresses().catch(() => [])` (keep setting `hotspotProblem`). With `hotspot` null the existing "Not on the same Wi-Fi? Make a hotspot" button reappears (it is gated on `canHotspot && !hotspot && !startingHotspot`) and already shows `hotspotProblem`, so retry works with fresh details on success. Check the NFC `$effect` reacts correctly (it reads `hotspot` and `connectUrl`).

## Acceptance criteria
- After a failed switch: no Wi-Fi QR for the old network, no stale address/code, the error is shown, and a retry button is visible.
- After a successful retry: fresh credentials and fresh addresses are shown.
- The repo has no component-test harness and adding one is a >50 KB dependency (needs owner approval), so do NOT add one. Instead: if you can extract the state transition into a small pure function in `src/pairing/hotspot.ts` (or a new tiny module) without making the component more complex, unit-test it in `tests/hotspot.test.ts`; otherwise keep the fix inline and write exact manual device steps in your report.
- `npm test`, `npm run check` pass.

## Scope / constraints
- Touch `src/ui/HostFlow.svelte` and, only if you extract logic, `src/pairing/hotspot.ts` + `tests/hotspot.test.ts`. Do NOT edit CLAUDE.md, AGENTS.md or README. No new dependencies. Existing style (no semicolons, 2-space indent).

## Checks
`npm ci` if needed, `npm test`, `npm run check`. Do NOT run `npm run test:e2e` or Gradle.

## Deliverable
Branch `fix-14-hotspot-switch-failure`, one commit (`Refresh connection details after a failed hotspot switch (#14)`, no attribution lines), pushed. Do NOT open a PR or merge.

## Report
Branch, SHA, files, tests added or manual steps, command results, anything not done.
