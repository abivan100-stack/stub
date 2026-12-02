# Fix #16: release the Android transfer service when a short transfer finishes during startup

GitHub issue: abivan100-stack/stub#16 (`gh issue view 16 -R abivan100-stack/stub`).

## Root cause
`android/app/src/main/java/com/abivan/stub/TransferService.java`: `letGo()` (~line 45) returns immediately when `!running`, and `running` is only set at the end of `onStartCommand` after the first HOLD intent is handled. JS calls `keepAlive` (HOLD via `startForegroundService`) and, for a tiny transfer, `release` before the service has handled that HOLD. The release is dropped; the HOLD is processed afterwards and the notification plus CPU/Wi-Fi wake locks stay until the 6-hour `MAX_HOLD_MS` safety net.

## Fix
- In `hold()`: set `running = true` right after `ContextCompat.startForegroundService(c, i)` returns without throwing (if it throws, leave `running` unchanged and let the exception propagate as now). Intents to the same service are delivered in order, so the LET_GO is handled after the HOLD.
- Keep `onDestroy` setting `running = false`. Reason bookkeeping (`reasons` set, `REASON_HOTSPOT` vs `REASON_TRANSFER`) stays as is so an independent hotspot hold survives a transfer release.
- Think through: LET_GO arriving while the service exists but before startForeground; LET_GO when the service was never started (startService on a non-running service from foreground starts it, onStartCommand handles LET_GO with empty reasons -> stopSelf; from background it throws and is caught). Document any residual edge case in the report.

## Acceptance criteria
- A JVM unit test in `android/app/src/test/java/com/abivan/stub/` (`unitTests.returnDefaultValues = true` is set, so Android framework calls are no-op stubs; Robolectric is NOT allowed). E.g. a `ContextWrapper` subclass that overrides `startService`/`startForegroundService` to count calls: `hold(...)` then immediately `letGo(...)` must result in a `startService` call for the release. Verify `getApplicationContext` etc. don't NPE; adapt if the stubs require it.
- Describe a device check in the report: send a tiny file, confirm the transfer notification disappears; with Stub's hotspot on, the hotspot notification stays.
- Existing tests pass.

## Scope / constraints
- Touch only `TransferService.java` and a new/existing test under `android/app/src/test/java/com/abivan/stub/`. Do NOT edit CLAUDE.md, AGENTS.md or README. No new dependencies.

## Checks
In `android/` with `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`, `JAVA_TOOL_OPTIONS=-Djavax.net.ssl.trustStoreType=Windows-ROOT`, JDK 21: `./gradlew testDebugUnitTest assembleDebug`. Do NOT run `npm run test:e2e`.

## Deliverable
Branch `fix-16-transfer-service-release`, one commit (`Release the Android transfer service when a short transfer finishes during startup (#16)`, no attribution lines), pushed. Do NOT open a PR or merge.

## Report
Branch, SHA, files, test added, Gradle result, device-check steps, residual edge cases.
