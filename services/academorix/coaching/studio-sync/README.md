# studio-sync (`services/academorix/coaching/studio-sync`)

Spec 047 Phase 2: Live Boards — a Coach Studio board edited by several Coaches at once, as a
Yjs (CRDT) document, with remote cursors. Online-only document collaboration over the Encore
app's own streaming; not an offline sync engine (`y-indexeddb` and friends are not used).

| Endpoint     | Kind                   | Path                     | Notes                                                    |
| ------------ | ---------------------- | ------------------------ | -------------------------------------------------------- |
| `studioSync` | `api.streamInOut` (WS) | `/studio/sync/:boardId`  | `auth: true`; frames in `@academorix/collaboration`      |

**Handshake.** `hello` (connection key, `canEdit`, colour) → client `sync1` (state vector) →
`sync2` (the diff it lacks + our state vector) → client `sync2` (what we lack: its offline
edits, 4.6) → `update` both ways; `aware` carries cursor + selection (never persisted).

**Ownership.** Studio owns the board and its document (`studio.board_documents`, RLS ENABLE +
FORCE). Loading (`studioBoardDocument`) and persisting (`saveStudioBoardDocument`) are studio's
internal endpoints, called from the stream handler as the Member — admission, the edit right
and the tenant all come from that AuthData. Studio merges what it is sent, re-projects
`content`, bumps `version` and publishes `record-changed`.

**Persistence (4.4).** Every 2 s while dirty (from an editor's own frames / heartbeats) and on
every editor's leave — so the last leave persists immediately.

**Limits.** A frame ≤ 64 KiB, a document ≤ 512 KiB (`too_large`), ≤ 60 updates/s and ≤ 30
awareness frames/s per connection (`rate_limited`), viewers without the edit right get
`read_only`, malformed updates `invalid`.

**Fan-out.** `studio-sync-fanout` + the shared-cache relay (`lib/realtime/relay.ts`, see
`services/platform/presence/README.md`). Remote instances apply each other's updates to their copy.

The flag `collaboration.liveBoards` (spec 042) gates the client; with it off the console opens
boards in single-editor mode with presence soft-locks and the version guard.

Tests: `studio-sync.test.ts` (two hubs over the real cache, a merging fake store);
`studio/collab.test.ts` covers studio's side.
