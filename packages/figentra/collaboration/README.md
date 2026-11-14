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

## Merge rules of the keyed document (spec 047)

A client writes the difference between the content it last saw (`before`) and its content now.
Only what that client changed is written:

- **Deleted remotely, untouched here:** an element another client deleted and this client did not
  change stays deleted; a stale copy never brings it back.
- **Edited here, deleted remotely:** an element this client edited while another client deleted it
  is written back with this client's values (the edit wins over the delete). The client that
  deleted it gets no sign: the element simply reappears on its board. (When the edit had already
  been sent before the delete arrived, the element stays deleted and the board editor offers to
  put it back: "Deleted while you were editing".)
- **Order:** an element's order (`__o`) changes only when this client added or moved it; a reorder
  made by another client survives an edit elsewhere in the same collection.
- **Batching:** an editor flushes its edits at most once per 50 ms. Reading a remote update
  writes the pending edits first and drops the queued batch, so a batch never runs against
  content from before the merge.

## Test

```bash
pnpm --filter @academorix/collaboration test
```

The tests cover the keyed document, the rules and the sessions, using an in-memory socket.
