# Fix #10: fail the transfer when a received chunk can't be saved

GitHub issue: abivan100-stack/stub#10 (read it with `gh issue view 10 -R abivan100-stack/stub`).

## Root cause
`src/transfer/peer.ts` `chunk()` (~line 337): the chunk hash is pushed to `inc.hashes` BEFORE `await inc.sink.write(data)`. If the write rejects, the error escapes to `serial()`'s catch (only logged), `this.incoming` stays set, later chunks keep being written, the root hash still matches (hashes describe what was sent), and both peers show done/Verified with missing bytes.

## Fix
- In `chunk()`: wrap `inc.sink.write(data)` in try/catch. On failure call `this.failIncoming('Couldn’t save this file. Is the device out of space?')` and return. Push the hash only AFTER a successful write.
- `failIncoming` already aborts the sink, marks the ticket failed and posts `bad`; leftover chunks/`end` are ignored once `incoming` is null; receiver Retry already accepts `failed`. Do not change the wire protocol.

## Acceptance criteria
- New test in `tests/transfer.test.ts` (reuse its FakeChannel helpers): multi-chunk transfer (>= 3 chunks) with a sink whose `write` rejects once. Assert receiver ticket `failed`, sender ticket `failed`, neither `done`, sink `abort` called.
- Then receiver calls `peer.retry(ticket)` with a healthy sink; the second attempt is `done` on both sides and the bytes are a byte-for-byte copy.
- Existing tests still pass.

## Scope / constraints
- Touch only `src/transfer/peer.ts` and `tests/transfer.test.ts`. Do NOT edit CLAUDE.md, AGENTS.md or README (the lead updates docs at integration).
- No new dependencies. Smallest correct diff; match the existing code style (no semicolons, 2-space indent).
- Other agents are fixing #11, #15 and #17 in `peer.ts` in parallel. Keep your change confined to `chunk()` to minimise conflicts.

## Checks to run (in your checkout)
`npm ci` if `node_modules` is missing, then `npm test` and `npm run check`. Do NOT run `npm run test:e2e` or Gradle (other agents share port 5174; the lead runs them at integration).

## Deliverable
Branch `fix-10-chunk-write-failure`, one commit (message: `Fail the transfer when a received chunk can't be saved (#10)`, no attribution lines), pushed to origin. Do NOT open a PR or merge.

## Report
Branch name, commit SHA, files changed, test names added, exact pass/fail output summary of `npm test` and `npm run check`, and anything you could not do.
