# Review: short codes and bug-audit round 2 fixes

**What changed:** diff `main..fix-audit-2` (the working tree of branch `fix-audit-2`; run `git diff main` for the full picture). It holds two pieces of work:

1. **Short codes.** Send shows a 6-character code. The other device types it on Home or Receive, and the WebRTC offer and answer swap through `api/pair.ts`, a Vercel function backed by a private Blob store and called over plain REST. Client: `src/pairing/shortcode.ts`, `SendFlow.svelte`, `ReceiveFlow.svelte`, `Home.svelte`, `App.svelte`. `.env.http` points e2e at a dead port.
2. **Fixes for GitHub issues #23–#29.** Run `gh issue view <n>` for the details.
   - Transfer races: `src/transfer/peer.ts`.
   - Cancelled Send attempt: `session.ts`, `SendFlow.svelte`.
   - Late relay link: `RemotePair.svelte`.
   - Hotspot started after leaving: `HostFlow.svelte`.
   - MediaStore name: `StubFilesPlugin.java`.

**Acceptance:**
- Each issue's failure no longer happens, and no new hang, leak or wrong state is introduced.
- The short-code flow handles offline use, expiry, wrong codes, leaving mid-flow and a failed answer upload.
- The API rejects bad input and can't be used to read or overwrite arbitrary blobs.

**Rules:** read-only. Don't edit, commit or push. `npx vitest run` is fine.

**Report:** findings only, most severe first. For each: severity (high, medium or low), `path:line`, the failure scenario, and a suggested fix. Say "none" if there are none.
