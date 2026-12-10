# Stub bug audit, round 2

Review checkout f04ddea (main) as a whole-repository snapshot. Issues #10–#19 were found by an earlier audit and are already fixed; don't report them again.

**Goal:** find correctness bugs that normal use can reach: lost or corrupted data, hangs, wrong state shown, leaks, crashes. Skip style, refactors and speculative hardening.

**Scope:** `src/` (pairing, transfer, ui, App.svelte, main.ts), `index.html`, `vite.config.ts`, and `android/app/src/main/java/com/abivan/stub/*.java`. Use the existing tests in `tests/` and `e2e/` as evidence of intended behaviour. README.md explains the product.

**Rules:** read-only. Don't edit, commit or push. Safe checks such as `npx vitest run` are fine.

**Report:** at most 10 findings, ranked most severe first. Give each one:
- severity (high, medium or low), with `path:line`
- trigger: the steps a user takes
- failure: what goes wrong
- evidence: the code that causes it
- a fix in 1–2 lines

Include only bugs you're confident are real. Name any area you didn't cover.
