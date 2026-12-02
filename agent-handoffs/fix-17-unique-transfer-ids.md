# Fix #17: keep transfer IDs unique within a session

GitHub issue: abivan100-stack/stub#17 (`gh issue view 17 -R abivan100-stack/stub`).

## Root cause
`src/transfer/peer.ts` `randomId()` (~line 67) returns 4 hex chars from 2 random bytes (65,536 values). `send()` uses it as the batch id with no collision check. Two outgoing batches with the same id make `accept`/`decline` (matched by batch) and ticket ids (`${batch}-NN`) collide, so tickets, bytes and acknowledgements land on the wrong batch.

## Fix
- Add `private newBatchId(): string` in `Peer` that loops `randomId()` until no ticket in `this.tickets` (either direction) has `t.batch === id`, and use it in `send()`. (Checking both directions is cheap and also avoids confusing display.) Keep the 4-hex-char format; it is shown to users.
- Another agent is adding a re-offer path for #11 that should also call `newBatchId()`; keep the name exactly `newBatchId`.

## Acceptance criteria
- New test in `tests/transfer.test.ts` (FakeChannel helpers): stub `crypto.getRandomValues` (e.g. `vi.spyOn`) so the first two candidate ids are identical, send two distinct batches, accept both on the receiver, and assert: batch ids differ, ticket ids are unique, each received file's bytes match the right source, both sender batches end `done`. Restore the spy after.
- Existing tests pass.

## Scope / constraints
- Touch only `src/transfer/peer.ts` and `tests/transfer.test.ts`. Do NOT edit CLAUDE.md, AGENTS.md or README. No new dependencies. Existing style.
- Other agents edit `peer.ts` for #10 (`chunk()`), #11 (retry/accept), #15 (`endIncoming`). Keep your change to `randomId`/`newBatchId`/`send`.

## Checks
`npm ci` if needed, `npm test`, `npm run check`. Do NOT run `npm run test:e2e` or Gradle.

## Deliverable
Branch `fix-17-unique-transfer-ids`, one commit (`Keep transfer IDs unique within a session (#17)`, no attribution lines), pushed. Do NOT open a PR or merge.

## Report
Branch, SHA, files, tests added, command results, anything not done.
