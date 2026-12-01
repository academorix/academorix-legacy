# studio-sync (`services/coaching/studio-sync`)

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

**The credential (ACA-2769).** A connection ends after 30 minutes (`MAX_LIFETIME_MS`, the same as
`/live/changes`, `/messaging/stream` and `/community/stream`): no error frame, the client reconnects
and the authHandler reads the credential again. Before admission, before every frame (each write
batch) and while quiet on each expiry, `identity.connectionLive` is asked, as the Member, whether the
session or API key, the account and the membership in the academy still stand; the answer is kept
at most 60 s (`lib/realtime/sync-socket.ts`). Revoked: the frame is not applied, `error:
signed_out`, and the stream closes; the client stops for good, like a sign-out. Identity
unreachable (an error or no answer in 15 s): a connection whose last answer was live keeps working
for at most 2 minutes from that answer's question (asked again every 5 s, never past the 30-minute
cap, never over a revocation); then, or with no live answer yet, `error: unavailable`, closed, the
client reconnects. Under support access (an operator acting for the member) there is no such grace,
and the grant is read from support uncached: once it is revoked or expires the next check, at most
60 s later, closes the socket `signed_out`. Behind
`identity.socketRevocationCheck` (off in production until its verify).

**Persistence (4.4).** Every 2 s while dirty (from an editor's own frames / heartbeats) and on
every editor's leave — so the last leave persists immediately.

**Limits.** A frame ≤ 64 KiB, a document ≤ 512 KiB (`too_large`), ≤ 60 updates/s and ≤ 30
awareness frames/s per connection (`rate_limited`), viewers without the edit right get
`read_only`, malformed updates `invalid`.

**Fan-out.** `studio-sync-fanout` + the shared-cache relay (`lib/realtime/relay.ts`, see
`services/platform/presence/README.md`). Remote instances apply each other's updates to their copy.

The flag `collaboration.liveBoards` (spec 042) gates the client; with it off the console opens
boards in single-editor mode with presence soft-locks and the version guard.

Tests: `studio-sync.test.ts` (two hubs over the real cache, a merging fake store; the credential
block drives the hub through the guard); `lib/realtime/sync-socket.test.ts` and
`platform/identity/connection-live.test.ts` cover the guard and identity's answer;
`studio/collab.test.ts` covers studio's side.
