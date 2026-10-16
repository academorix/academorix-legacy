# 0011 — Coach Studio: operation batches in the audit log, the formation as an object, board comments on Activity

- Status: Accepted
- Date: 2026-10-16
- Deciders: Claude (REMAINING-TASKS row 12.11), within the coach-studio lane plan (X.74 wiring, X.76, X.79)
- Builds on: the StudioDocument layer (`packages/academorix/domain/src/studio/document.ts`), Live Boards
  (spec 047), Activity (spec 056 §14, D10)

## Context

- The domain had an operation layer (named batches, one undo step each, AI proposals, remote-delete
  conflicts) that nothing used: the console editor ran bare commands on a `BoardHistory`, and studio
  audited a board save with its version only.
- A board's formation was a bare `formationId` next to tokens carrying `slotId`. Switching formations was a
  whole-board replace, the shape could not be selected, snapped back, detached or saved, and custom shapes
  had nowhere to live.
- The studio shell had a comments slot no screen filled. Activity (comments on records) is readable only by
  `console.workspace` at the academy root, so a coach could not comment on their own team's board.

## Decision

1. **Every edit is a batch.** The editor keeps a `StudioDocument`; a command runs as `commitBatch`, a
   gesture (drag, nudge, text edit) grows one batch through `extendBatch` until `sealBatch`, and undo / redo
   are recorded as batches (`undoBatch` / `redoBatch` with meta). Batch names are a fixed list
   (`BATCH_NAMES`), never free text.
2. **Batch audit.** A save carries `summarizeBatches(drainCommitted(doc))`; studio validates them
   (`cleanSummaries`: names from the list, op-type counts, element ids, ≤ 50 per call) and publishes one
   `studio_board.batch_committed` per batch, deduplicated per board + batch id, the actor always the caller.
   `studio_board.saved` keeps a server-derived element diff, so the record never depends only on what the
   client says. Live Boards have no save: the editor reports batches through
   `POST /studio/boards/:id/batches` a few seconds after the last edit and on leaving.
3. **Remote deletes.** Each remote Live Board state goes through `receiveRemote`; an element this coach
   edited that a peer deleted opens a dialog (put it back as a `restore` batch, or leave it deleted). Remote
   wins until the coach chooses.
4. **Formation object (board schema v2).** `content.formation` = `{ templateId, name, format, area, slots }`
   replaces `formationId`. The board keeps a snapshot of the slots, so a template can be edited or archived
   without moving anything on any board. v1 documents migrate on read (`migrateBoardContent`, studio's
   `storedContent`, the live hook writes the upgrade back once); `BOARD_SHAPE` lists `formation` and keeps
   `formationId` so a v1 Yjs document still reads. Operations: lay / re-flow by slot then role, mirror for
   opponents, select the shape, snap back, detach, capture the current players, retarget to another surface.
   Saved templates live in studio's `formation_templates` (own → owner; academy → `studio.academy.edit`).
   Lineups keep `formationId` against the built-in library.
5. **Board comments on Activity.** `board` is a record type (`BRD-000123`). Activity lifts its root-only rule
   for owner-checked types: for a board it asks studio (`studioRecordAccess`) whether the caller can read it.
   Top-level board comments carry an optional `anchor` (`{ elementId | null, x, y }`, metres), drawn as
   numbered pins that follow their element. Mentions resolve against the workspace plus the coaches studio
   says can read the board (`studioRecordReaders`, each candidate's grants from iam). Board comments take no
   attachments, because files serves attachments to `console.workspace` only.

## Consequences

- The audit log shows what was done on a board, step by step, with ids and counts, and never a label or a
  note. A client can under-report batches; it cannot forge another actor or write free text.
- A schema bump (v2) touches every reader: always read stored boards through `storedContent`.
- Activity now depends on studio for one record type; any other owner that wants per-record readers needs
  the same kind of internal read check (and its own entry in `OWNER_CHECKED`).

## Revival trigger

- Attachments on board comments: when files can authorise by the owning record's read check.
- Custom formations on lineups: when lineups move to the formation object too.
