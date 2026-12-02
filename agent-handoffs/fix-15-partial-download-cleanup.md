# Fix #15: clean up partial Android downloads when saving fails at the end

GitHub issue: abivan100-stack/stub#15 (`gh issue view 15 -R abivan100-stack/stub`).

## Root cause
1. `android/app/src/main/java/com/abivan/stub/StubFilesPlugin.java` `close()` (~line 89) removes the target from `open` and then, if `t.out.close()` or the MediaStore `IS_PENDING=0` update throws, rejects without deleting anything: a pending MediaStore row (Android 10+) or a partial file in the app folder (Android 7-9) is left behind.
2. `src/transfer/peer.ts` `endIncoming()` (~line 349): when `inc.sink.close()` throws (e.g. the native sink's final `flush()` write fails, so the plugin's `close` is never called and the target stays open), it marks the ticket failed but never calls `sink.abort()`.

## Fix
- Java: extract the cleanup in `abort()` into `private void discard(Target t)` (close stream quietly, delete `t.uri` via resolver if set, delete `t.file` if set). Use it in `abort()` and in `close()`'s catch before `call.reject(...)`.
- TS: in `endIncoming()`'s catch, `await inc.sink.abort().catch(() => {})` before marking failed (sink abort must be safe after a failed close: check `nativeSink`, `memorySink`, `folderSink` in `src/transfer/sink.ts` / `native.ts`; native `abort` on an already-removed id resolves fine).
- Successful saves must be unchanged and still openable.

## Acceptance criteria
- New test in `tests/transfer.test.ts` (FakeChannel helpers): a sink whose `close` rejects. Assert receiver ticket `failed`, sender ticket `failed`, sink `abort` called.
- New test in `tests/native.test.ts` (mocked plugin): a write that rejects during `close()`'s final flush leads to `abort` being callable and called by the peer flow, or at least that `nativeSink().abort()` after a failed close calls the plugin's `abort`.
- Java cleanup can't be unit-tested without Robolectric (not allowed). Keep it minimal and obviously correct; describe in the report a device check (e.g. temporarily throw in `close()` and confirm no file/pending row remains in Download/Stub).
- Existing tests pass.

## Scope / constraints
- Touch `StubFilesPlugin.java`, `src/transfer/peer.ts` (only `endIncoming`), `tests/transfer.test.ts`, `tests/native.test.ts`. Do NOT edit CLAUDE.md, AGENTS.md or README. No new dependencies.
- Other agents edit `peer.ts` for #10 (`chunk()`), #11 (retry/accept), #17 (batch ids). Stay inside `endIncoming`.

## Checks
`npm ci` if needed, `npm test`, `npm run check`; in `android/` with `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`, `JAVA_TOOL_OPTIONS=-Djavax.net.ssl.trustStoreType=Windows-ROOT`, JDK 21: `./gradlew testDebugUnitTest assembleDebug`. Do NOT run `npm run test:e2e`.

## Deliverable
Branch `fix-15-partial-download-cleanup`, one commit (`Clean up partial Android downloads when saving fails at the end (#15)`, no attribution lines), pushed. Do NOT open a PR or merge.

## Report
Branch, SHA, files, tests added, Gradle/npm results, device-check steps, anything not done.
