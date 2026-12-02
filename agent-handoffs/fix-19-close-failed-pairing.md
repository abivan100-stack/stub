# Fix #19: close failed WebRTC pairing attempts immediately

GitHub issue: abivan100-stack/stub#19 (`gh issue view 19 -R abivan100-stack/stub`).

## Root cause
`src/pairing/session.ts`:
- `acceptOffer()` (~line 144) calls `opened(pc, channel)` (starts a 20 s timer plus `connectionstatechange` listener) BEFORE `setRemoteDescription` / `createAnswer` / `setLocalDescription` / `gathered`. If any of those throw, `acceptOffer` rejects, but the `RTCPeerConnection` stays open and the timer runs for 20 s (its later rejection is swallowed by `link.catch(() => {})`). `src/ui/ReceiveFlow.svelte` lets the user retry right away, so the old attempt is still alive.
- `createOffer().complete()` (~line 125) has the same pattern: `opened()` then `setRemoteDescription(desc)`; if that throws, the timer and listener remain.

## Fix
- Give `opened()` a way to be torn down immediately, e.g. return `{ link, abort }` or accept an `AbortSignal`; `abort` clears the timer, removes the listener, and closes `pc`. Alternatively wrap setup in try/catch that closes `pc` and clears the timer. Choose the smallest clear design.
- `acceptOffer`: the `datachannel` listener must still be attached before `setRemoteDescription` (keep the `channel` promise where it is). On any setup failure: tear down immediately, then rethrow the original error.
- `complete()`: on `setRemoteDescription` failure, tear down immediately and rethrow.
- Success paths unchanged; `cancel()` still closes.

## Acceptance criteria
- New tests (new file `tests/session.test.ts` or inside `tests/pairing.test.ts`): stub a fake `RTCPeerConnection` global (`vi.stubGlobal`) whose `setRemoteDescription` (or `createAnswer`) rejects; feed `acceptOffer` a valid encoded offer (build one with `encodeDescription` from `src/pairing/sdp.ts`, or reuse the OFFER fixture in `tests/pairing.test.ts`). Assert `close()` was called and, with `vi.useFakeTimers()`, `vi.getTimerCount()` is 0 right after the rejection. Same for `complete()` with a failing `setRemoteDescription`.
- A retry with a fake connection that succeeds resolves `link` when the fake channel opens.
- Existing tests pass.

## Scope / constraints
- Touch `src/pairing/session.ts` and tests only. Do NOT edit CLAUDE.md, AGENTS.md or README. No new dependencies. Existing style.

## Checks
`npm ci` if needed, `npm test`, `npm run check`. Do NOT run `npm run test:e2e` or Gradle.

## Deliverable
Branch `fix-19-close-failed-pairing`, one commit (`Close failed WebRTC pairing attempts immediately (#19)`, no attribution lines), pushed. Do NOT open a PR or merge.

## Report
Branch, SHA, files, tests added, command results, anything not done.
