# Re-review: follow-up fixes after the first review of `fix-audit-issues`

## Goal
Check that the three findings from the first review (`agent-handoffs/review-audit-fixes.md`) were handled correctly, and that the follow-up changes add no new bugs. READ ONLY: do not edit, commit, push, or open PRs.

## The first review's findings and what was done
1. **major, #13**: `StubHostServer` marked the session relayed before writing the first frame, and close frames counted too.
   Done: `awaitPeer(self, phone)` no longer marks anything. `forward()` sets `relayed = true` only after a data (non-close) frame was written to the socket that is still the current other end. Before that, a write error frees the other end's slot (if it is still current), closes it, and waits for a reconnect. A frame written to an end that was replaced during the write is sent again to the replacement. Test added: `aCloseFrameBeforeAnyDataDoesNotLockTheSession` (fails on the previous commit, passes now).
2. **major, #17**: simultaneous offers from both peers with the same batch id.
   NOT changed, judged not a bug: every lookup that can see both directions also filters on `dir`: `find(dir, id)`, `inBatch` (in only), the `accept`/`decline` handlers (out only), `pending()` (in only), the `sinks` map (incoming batches only), the `accepted` set (outgoing batches only), and `Transfer.svelte`'s keyed each (`t.dir + t.id`). If you disagree, give a concrete message sequence that goes wrong.
3. **major, #18**: an HTTP error response was treated as file contents.
   Done: `takeShared` throws on `!r.ok`, so the file lands in `failed`. Test added (fails on the previous commit, passes now).

## What to review
`git diff df8667a..HEAD` on branch `fix-audit-issues` (in `C:\Users\user\Documents\abivan-works\stub`, or your checkout after `git fetch`). Files: `android/app/src/main/java/com/abivan/stub/StubHostServer.java`, its test, `src/transfer/native.ts`, `tests/native.test.ts`, `CLAUDE.md`/`AGENTS.md` (docs). For #17's judgement, read `src/transfer/peer.ts` and `src/ui/Transfer.svelte`.

Focus on `forward()`/`endSide()`/`relay()` locking and thread interplay in `StubHostServer`: deadlocks, a lost or duplicated frame after relaying started, a slot left set or wrongly cleared, and a session that locks or ends when it shouldn't. Java 8 APIs only.

## Report format
Findings, most severe first. For each: severity (`critical` | `major` | `minor` | `nit`), file:line, the concrete failing scenario, and a suggested fix (do not apply it). Then one line each for findings 1–3: `resolved` / `not resolved (why)`. If you find nothing, say so explicitly.
