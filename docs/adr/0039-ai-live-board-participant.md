# 0039 — Academorix AI on Live Boards: a participant for one member, drafting on its own layer

- Status: Proposed
- Date: 2026-11-12
- Deciders: the owner (pending); drafted by Claude
- Builds on: spec 047 (presence, Live Boards), ADR 0029 (Studio operation batches, remote-delete
  conflicts), `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md` §7 and §13, `cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md`
  item 13 (C11)
- Read first: `services/platform/presence/AGENTS.md`, `services/coaching/studio-sync/AGENTS.md`

## Context

What exists, from the code:

- **Presence** (`services/platform/presence`): one authenticated stream per client, Rooms per record.
  Admission is the owner's read check, called as the member (`board` / `plan` / `lineup` → studio's
  `studioRecordAccess`). A Presence Event carries identity, state, room, seq and version only;
  `isContentFree` drops anything else. A participant is `ParticipantWire { userId, name, avatarRef,
  colour, state }`, kept in the cache for 30 s and refreshed by heartbeats.
- **Live Boards** (`services/coaching/studio-sync`): a Yjs document per board. Studio owns it
  (`board_documents`); studio-sync loads and persists only from inside the stream handler, with the
  member's AuthData. Cursors and selections travel in `aware` frames and are never persisted. A
  server `update` frame does not say who sent it.
- **Studio AI** (`POST /studio/ai/proposals`): the coach types an instruction; the editor sends the
  board on screen; the answer is an `OperationBatch` with source `ai`. `proposeBatch` stores it in
  `StudioDocument.proposals` and never touches the board; `acceptProposal` applies it as one batch
  (ADR 0029). `receiveRemote` already finds elements a peer deleted while this coach edited them.
- The owner wants AI on a shared board to look like a person in the room ("Academorix AI for
  <member>", lime cursor, the AI mark), to draft without fighting people for elements, and to stop
  when asked.

## Decision

1. **AI is hosted by the member's own editor, not by a server bot.** The member's client makes the AI
   request, shows the AI's presence and cursor, and holds the drafts. AI exists in a room only while
   that member is in it. It can never be in a room the member could not join, because it rides on the
   member's admitted connection.
2. **Presence: a second participant tied to the member.**
   - `ParticipantWire` gains `agent: boolean`. The AI participant has the member's `userId`, the
     member's display name and `agent: true`. Clients render it as "Academorix AI for <name>" with
     the AI mark and lime; people keep their own colours.
   - A new client frame `{ t: "agent", room, state: "working" | "idle" | "off" }` is accepted only on
     a connection whose member has already joined that room. The server keeps the AI participant
     under its own cache key next to the member's (same 30 s TTL, refreshed by the member's
     heartbeats) and fans out `joined` / `state` / `left` as for a person.
   - The AI leaves when the member leaves, the socket closes, or the member presses Stop.
   - `isContentFree` adds `agent` to its allow-list. No instruction text, draft or record field ever
     goes into a Presence Event.
3. **Cursor: an extra entry in the member's awareness.** The member's `aware` frame may carry an
   `ai` part (cursor in board metres, the ids of the elements the AI is drafting on). Same limits as
   today (≤ 30 awareness frames per second per connection), never persisted. Other coaches see the
   AI cursor move to what it is working on.
4. **The draft layer is the member's own, outside the shared document.** Drafts are
   `StudioDocument.proposals` in the member's editor, made by the existing `POST /studio/ai/proposals`
   with the board on screen. They are not written into the Yjs document, not persisted and not sent
   to other coaches. Other coaches see that AI is working and where, not the draft.
5. **Keep goes through the normal write.** "Keep" on one or more drafts runs `acceptProposal`: one
   batch with source `ai`, applied to the Yjs document like any edit, persisted by studio with a new
   version, audited as `studio_board.batch_committed` (ids and counts only). Undo works as for any
   batch.
6. **A person's change marks a draft, never the other way round.** Each draft records the state of
   each element it touches when it was made. When a remote update changes or deletes one of them,
   the draft is marked "Changed by <name>, check again" and Keep is disabled until the member asks AI
   to redo it or discards it. To name the person, studio-sync adds `from` (the sender's peer key) to
   relayed `update` frames; the client looks the name up in the peers it already knows from `aware`.
   Without a known peer the label is "Changed by someone else".
7. **Stop.** Stop cancels the running request (no further steps are charged, ADR 0038), sets the AI
   participant to `off` and removes its cursor. Drafts already made stay in the member's panel until
   Keep or Discard, and are gone when the member leaves the board.
8. **Who can use it.** Only members who can edit the board (`canEdit` in the sync `hello`) and who can
   use Studio AI (`ai.studio.agent` and the academy's AI switch). A read-only viewer sees the AI of
   others but cannot start one. Under-18 athletes and families never get it (they do not edit boards).
9. **Avatars.** The header stacks everyone in the room plus each working AI. With several coaches each
   running AI, each AI is labelled with its member's name.

## Consequences

- No new service, table or server-side AI client. Presence gains one field and one frame;
  studio-sync gains `from` on relayed updates; the editor gains draft marking.
- Drafts are private to the member until Keep. Two coaches can draft on the same element; whoever
  keeps first changes the board, and the other's draft is marked to check again.
- Drafts are lost if the member's browser closes before Keep. That is accepted for v1: they are
  drafts, and asking again is cheap.
- The presence PII row in the root `AGENTS.md` and in `services/platform/presence/AGENTS.md` gains the
  AI participant (same audience and retention as the member's own entry).
- Accessibility: AI joining, working and stopping are announced like a person joining; the draft list
  is a normal list with Keep / Discard buttons; the cursor is never the only signal of what AI is doing.

## Alternatives considered

- **A server-side AI client in the Yjs room.** It would need its own AuthData to load and persist,
  which studio-sync's rules forbid outside a member's stream handler, and it would edit the shared
  document directly. Rejected.
- **A shared draft layer inside the Yjs document** (everyone sees AI drafts as ghosts). Good for
  teamwork, but AI output would travel to every peer, sit in the relay log and need its own
  persistence and retention, and `BOARD_SHAPE` would gain a collection that is not board content.
  Rejected for v1; see Revival trigger.
- **AI edits the board directly, with Undo.** Fast, but it breaks rule 3 (AI drafts; people decide)
  and fights people for elements in real time. Rejected.
- **AI as a separate "user" with its own account.** Needs a new identity, its own grants and its own
  admission path. Rejected; AI acts only for one member, inside that member's rights.

## Revival trigger

- Coaches ask to review each other's AI drafts before Keep: design a shared, persisted draft layer
  (studio-owned, with retention) and amend this ADR.
- Presence admits a new record type (plans, lineups) where AI drafting is wanted: reuse the same
  participant shape.
