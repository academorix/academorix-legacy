# site-sync (`services/comms/site-sync`)

Website co-editing (plan `cbc6fc6270:docs/plans/sites-builder-2026-11-12.md` §18, Stage 3b): several members
edit the academy website's draft together as one Yjs (CRDT) document. Behind `sites.coedit` and
`sites.builder` (both on everywhere from day 1, owner 15 Nov); with either off the stream answers `not_found` and the Website editor keeps 3a's
autosave. Online only: while a connection is down the editor pauses, then joins again with a fresh
copy.

| Endpoint      | Kind                   | Path            | Notes                                                    |
| ------------- | ---------------------- | --------------- | -------------------------------------------------------- |
| `websiteSync` | `api.streamInOut` (WS) | `/website/sync` | `auth: true`; no parameter (the caller's academy); frames in `@academorix/collaboration` |

**Handshake.** As Live Boards: `hello` (connection key, `canEdit: true`, colour) and `saved` (the
draft's version and the stored state vector) → client `sync1` → `sync2` → `update` both ways.
`aware` carries the selected section id only (one id the document has); the cursor is dropped.
`saved { version, sv }` / `refused { code, problem }` report every snapshot to every member.

**Ownership.** Marketing owns the site and the shared state (`site_live_documents`, migration 13,
RLS ENABLE + FORCE). Loading (`siteLiveDocument`), the snapshot (`saveSiteLiveDocument`) and
re-admission (`siteLiveAccess`) are marketing's internal endpoints, called from the stream handler
as the member: tenant, `site.content.edit` (re-read from iam), both flags and RLS come from that
AuthData. The document key is the tenant id; a frame never names a tenant.

**Re-admission.** On the member's own heartbeat once a minute (`READMIT_MS`): refused or
unreachable → `error: not_found` and the stream closes.

**Snapshot.** Every 2 s while dirty, as the member whose edit made it due, and on that member's
leave (the last leave always persists). Marketing merges (never replaces), projects the draft, runs
the checks of `PUT /marketing/site/v2` (safety, 256 KB, choices re-checked) and writes it under an
optimistic version. A draft saved elsewhere comes back as an update and reaches every member.

**Compaction.** A copy opened while no live session holds the draft anywhere (`site-sync/live/:tenant`
absent, 90 s TTL, refreshed by every open copy) asks marketing to rebuild a grown state from the
draft.

**Limits.** A frame ≤ 64 KiB, the state ≤ 512 KiB (`too_large`), ≤ 60 updates/s and ≤ 30 awareness
frames/s per connection (`rate_limited`), ≤ 20 members per academy per instance (`unavailable`),
malformed updates `invalid`.

**Fan-out.** `site-sync-fanout` + the shared-cache relay (`lib/realtime/relay.ts`).

Tests: `site-sync.test.ts` (two hubs over the real cache, a fake marketing that admits and merges);
`marketing/site-live.test.ts` covers marketing's side.
