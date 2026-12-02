# Fix #18: keep readable files from a partly failed Android share

GitHub issue: abivan100-stack/stub#18 (`gh issue view 18 -R abivan100-stack/stub`).

## Root cause
`src/transfer/native.ts` `takeShared()` (~line 107) reads every shared URI with `Promise.all`. One unreadable file rejects the whole call. The native side (`StubSharePlugin.take`) has already handed over and cleared the list, so the readable files are lost too, and `src/App.svelte` `collectShared` shows one generic alert.

## Fix
- `takeShared()` returns `{ files: File[]; failed: string[] }` (failed = display names). Use `Promise.allSettled`. Keep returning `{ files: [], failed: [] }` on the web.
- `src/App.svelte` `collectShared`: append readable `files` to `shared` once; if `failed.length` and some files succeeded, alert naming the failed files (e.g. `Couldn't read: a.pdf, b.jpg`); if every file failed, alert `Couldn't read any of the shared files.` Keep the existing outer `.catch` for a failure of `take()` itself.
- Update any other caller of `takeShared` (grep) and the export in `src/transfer/index.ts` if needed.

## Acceptance criteria
- New tests in `tests/native.test.ts` (it already mocks `@capacitor/core`; extend the mock with `take` returning shared files and `Capacitor.convertFileSrc`, and stub `fetch` with `vi.stubGlobal`): a mixed batch where one fetch rejects returns the readable files exactly once plus the failed name; an all-failing batch returns no files and every name in `failed`.
- `npm test`, `npm run check` pass.

## Scope / constraints
- Touch `src/transfer/native.ts`, `src/App.svelte` (only the `collectShared` block), `tests/native.test.ts`. Do NOT edit CLAUDE.md, AGENTS.md or README. No new dependencies. Existing style.
- Another agent edits `src/App.svelte` for #12 (the `registerSW` lines). Stay inside `collectShared`.

## Checks
`npm ci` if needed, `npm test`, `npm run check`. Do NOT run `npm run test:e2e` or Gradle.

## Deliverable
Branch `fix-18-partial-share`, one commit (`Keep readable files from a partly failed Android share (#18)`, no attribution lines), pushed. Do NOT open a PR or merge.

## Report
Branch, SHA, files, tests added, command results, anything not done.
