# Fix #11: make Retry work after cancelling before acceptance

GitHub issue: abivan100-stack/stub#11 (`gh issue view 11 -R abivan100-stack/stub`).

## Root cause
`src/transfer/peer.ts`: a sender cancels an outgoing ticket while it is `waiting` (receiver never accepted its batch). `retry()` (~line 148) then calls `enqueue()` and sends the file, but the receiver has no sink for that batch (`startIncoming`, ~line 326, returns early because `this.sinks.get(t.batch)` is undefined). The sender sends every chunk, posts `end`, and stays on `checking` forever. The receiver's own Retry on such a ticket (`retry` for dir `in` posts `{t:'retry'}`) hits the same dead end, leaving the receiver on `queued`.

## Fix
- Sender keeps `private accepted = new Set<string>()`; add the batch in the `case 'accept'` handler.
- New private `reoffer(t)` for an outgoing ticket whose batch is not in `accepted`: give it a fresh batch id and ticket id (`${batch}-01`), re-key `this.files` (delete old id, set new id), `reset(t, 'waiting')`, and post a new `{t:'offer', batch, files:[{id,name,size,type}]}`. Generate the batch id with the same generator `send()` uses (another agent is making that generator collision-free for #17; if you add a helper, name it `newBatchId()` and use it in both places).
- `retry(t)` for dir `out`: if `!this.accepted.has(t.batch)` call `reoffer(t)` else `enqueue(t)` (as now).
- `case 'retry'` (receiver asked to resend): if the ticket's batch is not accepted, `reoffer(t)` instead of `enqueue(t)`.
- Receiver side needs no change: the fresh offer arrives as a new pending batch it can accept or decline; the old cancelled ticket stays cancelled.

## Acceptance criteria
- New tests in `tests/transfer.test.ts` (reuse FakeChannel helpers):
  1. Sender sends, cancels while `waiting`, taps retry: receiver gets a new pending batch; receiver accepts; both sides end `done` with the right bytes. Sender never stays on `checking`.
  2. Same, but receiver declines the fresh offer: sender ticket ends `declined`, not `checking`.
  3. Receiver-initiated retry of a ticket cancelled before acceptance also produces a fresh offer.
- Existing tests still pass.

## Scope / constraints
- Touch only `src/transfer/peer.ts` and `tests/transfer.test.ts`. Do NOT edit CLAUDE.md, AGENTS.md or README.
- No new dependencies. Smallest correct diff; existing style (no semicolons, 2-space indent).
- Other agents edit `peer.ts` for #10 (`chunk()`), #15 (`endIncoming()`), #17 (batch id generation). Keep your change local to `retry`, the `accept`/`retry` message cases and the new helper.
- Check `src/ui/Transfer.svelte` still compiles against any changed fields (it looks tickets up by `id` + `dir`).

## Checks
`npm ci` if needed, then `npm test` and `npm run check`. Do NOT run `npm run test:e2e` or Gradle.

## Deliverable
Branch `fix-11-retry-after-cancel`, one commit (`Make Retry work after cancelling before acceptance (#11)`, no attribution lines), pushed to origin. Do NOT open a PR or merge.

## Report
Branch, commit SHA, files changed, tests added, `npm test` / `npm run check` result summary, anything not done.
