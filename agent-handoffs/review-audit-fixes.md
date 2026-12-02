# Review: bug-audit fixes #10–#19 on branch `fix-audit-issues`

## Goal
Independent correctness review of the combined fixes for GitHub issues #10–#19 before they merge to `main`. You are the reviewer: READ ONLY. Do not edit, commit, push, or open PRs.

## What to review
- The diff: `git diff main...fix-audit-issues` in `C:\Users\user\Documents\abivan-works\stub` (or `git diff main...origin/fix-audit-issues` after `git fetch`).
- The per-issue handoffs that define each fix and its acceptance criteria, in `agent-handoffs/`:
  `fix-10-chunk-write-failure.md`, `fix-11-retry-after-cancel.md`, `fix-12-sw-update-during-transfer.md`, `fix-13-relay-reconnect.md`, `fix-14-hotspot-switch-failure.md`, `fix-15-partial-download-cleanup.md`, `fix-16-transfer-service-release.md`, `fix-17-unique-transfer-ids.md`, `fix-18-partial-share.md`, `fix-19-close-failed-pairing.md`.
- The issues themselves: `gh issue view <n> -R abivan100-stack/stub`.
- Inspect only the changed files and their direct callers/tests.

## Known, intentional deviations (do not report unless they are actually wrong)
- #11 also stops a receiver-side Retry on a never-accepted ticket from flipping it to `queued` (the sender re-offers as a new batch instead).
- #13 rewrote one existing test, because a token holder replacing a stale guest is now the intended behaviour.
- #16 also changed `stopSelf()` to `stopSelf(startId)` on LET_GO, and split chained `Intent` builders so the JVM unit test (stubbed Android) can run.
- The worker commits did not touch CLAUDE.md/AGENTS.md; the lead updates both in the integration commit.

## Focus
1. Does each fix remove the root cause named in its handoff, for every caller, not just the reported path?
2. Regressions in the protocol (`src/transfer/peer.ts`, where #10, #11, #15 and #17 interact), relay threading and locking (`StubHostServer.java`), service lifecycle (`TransferService.java`), service-worker update gating (`App.svelte`, `vite.config.ts`), and WebRTC teardown (`session.ts`).
3. Tests: do they really fail without the fix and assert the acceptance criteria, or are any vacuous or flaky?
4. Android 7+ compatibility (Java 8 APIs) and the existing code style.

## Deliverable / report format
A list of findings, most severe first. Each finding gives:
- severity: `critical` | `major` | `minor` | `nit`
- file:line
- what is wrong, and a concrete scenario (inputs/state leading to wrong behaviour)
- suggested fix (a short description; do not apply it)
Then one line per issue #10–#19: `fixed` / `partly fixed (why)` / `not fixed (why)`.
If you find nothing wrong in an area, say so explicitly. Do not pad with style opinions.
