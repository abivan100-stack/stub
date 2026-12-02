# Fix #13: recover from a dropped phone-relay handshake

GitHub issue: abivan100-stack/stub#13 (`gh issue view 13 -R abivan100-stack/stub`).

## Root cause
`android/app/src/main/java/com/abivan/stub/StubHostServer.java` `relay()` (~line 194): the guest (or phone) WebSocket claims its slot (`guestEnd = c` / `phoneEnd = c`) before the 101 handshake and the slot is never released. If that first socket dies before pairing completes, the guest's built-in retry (`src/pairing/relay.ts` `relayLink`, 3 attempts) gets 403 "Not allowed" every time, because `guestEnd != null`. `pairing.guest(got)` also fires per guest connection, so a second call would make the phone page open a second phone socket (403) and fail.

## Fix (server only)
- Add a `relayed` flag (guarded by `this`): set true when the first data frame (any opcode other than ping/pong/close) is forwarded in either direction.
- While `!relayed`, a new socket with the valid token and the same role REPLACES a stale end: close the old socket, take the slot, `notifyAll()`. The thread of the replaced socket must exit WITHOUT closing the other end and WITHOUT clearing the slot it no longer owns (check `slot == c` before clearing).
- When an end's thread finishes before `relayed` (EOF/error, or other side never arrived), clear its own slot (only if it still owns it) and do NOT close the other end, so a reconnect can take over.
- After `relayed`, keep today's behaviour: one side gone ends the session for both, and new sockets are refused.
- Call `pairing.guest(token)` only for the FIRST guest that reaches the 101 (track a flag), so the phone page links once.
- The pump that forwards frames to the other side must look up the CURRENT other end per frame (under the lock) rather than a socket captured once, so a replaced guest receives phone frames. A write failure to an end that has since been replaced (before `relayed`) must not end the session.
- Keep the one-guest limit: only the holder of the token can reconnect; a different/missing token is still 403.

## Acceptance criteria
New JUnit tests in `android/app/src/test/java/com/abivan/stub/StubHostServerTest.java` (raw sockets, as the existing tests do):
1. Pair with PIN, guest opens WS, guest drops; guest reconnects with the same token and gets 101; phone (loopback) connects; frames pass both ways (guest->phone and phone->guest).
2. `pairing.guest` is called exactly once across the drop and reconnect.
3. A socket with a wrong token is still refused (403), and after data has been relayed a reconnect is refused and a drop closes the other side.
- Existing tests still pass.

## Scope / constraints
- Touch only `StubHostServer.java` and `StubHostServerTest.java`. Do NOT edit CLAUDE.md, AGENTS.md or README. No new dependencies. Java 8-compatible APIs only (the file targets Android 7+; no `readNBytes`, no `java.util.Base64`).
- Mind thread-safety: all slot reads/writes under `synchronized (this)`; keep writes to one socket serialized as `writeFrame` does.

## Checks
In `android/`: set `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk` and `JAVA_TOOL_OPTIONS=-Djavax.net.ssl.trustStoreType=Windows-ROOT`, use JDK 21, run `./gradlew testDebugUnitTest assembleDebug`. Also `npm test` from the repo root (`npm ci` if needed). Do NOT run `npm run test:e2e`.

## Deliverable
Branch `fix-13-relay-reconnect`, one commit (`Recover from a dropped phone-relay handshake (#13)`, no attribution lines), pushed. Do NOT open a PR or merge.

## Report
Branch, SHA, files, tests added, Gradle and npm results, any design trade-offs or remaining risks.
