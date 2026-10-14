# @academorix/collaboration

The shared logic for live presence and live documents (spec 047): the presence protocol, the rules
both ends apply (reconnect backoff, update coalescing, dedupe, truncation, announcements, limits), a
keyed Yjs document codec, and transport-agnostic presence and document sessions. It has no UI and no
platform code. The console and the mobile app render their own components over the `@academorix/api`
hooks and pass in their own socket.

## Public surface

Everything is exported from the root `@academorix/collaboration`:

| Module                  | What it gives                                                          |
| ----------------------- | ---------------------------------------------------------------------- |
| `protocol.ts`           | Presence and document message types and their validators               |
| `rules.ts`              | Backoff, coalescing, dedupe, truncation and announcement rules         |
| `base64.ts`             | Encoding helpers for document updates on the wire                      |
| `keyed-doc.ts`          | The keyed Yjs document codec                                           |
| `socket.ts`             | The socket interface the sessions expect (no concrete transport)        |
| `presence-session.ts`   | Presence session: who is viewing or editing a record                   |
| `doc-session.ts`        | Live-document session: applies and emits document updates              |

## Test

```bash
pnpm --filter @academorix/collaboration test
```

The tests cover the keyed document, the rules and the sessions, using an in-memory socket.
