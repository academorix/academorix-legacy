import { ApiError } from "../errors";

/*
 * Concurrency tokens of the fixture (apps/academorix/docs/src/internal/specs/oversight-api.md, "Wire protocol", 7.5). Every
 * record an official can edit has a key (`brand:<authority>`, `case:<serial>`, ...) and a counter
 * in the demo state that goes up on every write to it. The token a read sends is `r<count + 1>`,
 * so a record nobody wrote has `r1`. A write compares the token it was given only when it was
 * given one, and answers `aborted` with reason `stale_revision` when it differs.
 */

interface Counted {
  revisions?: Record<string, number>;
}

/** The record's current token. */
export const revisionOf = (state: Counted, key: string): string =>
  `r${(state.revisions?.[key] ?? 0) + 1}`;

/** Every write to the record calls this once it has changed it. */
export function bumpRevision(state: Counted, key: string): void {
  state.revisions = { ...state.revisions, [key]: (state.revisions?.[key] ?? 0) + 1 };
}

/** Refuses a write made from an older view of the record. A write with no `revision` passes. */
export function checkRevision(state: Counted, key: string, given: string | undefined): void {
  if (given === undefined) return;
  if (given !== revisionOf(state, key))
    throw new ApiError(
      "aborted",
      "This changed since you opened it. Reload it and decide again.",
      [],
      "stale_revision",
    );
}
