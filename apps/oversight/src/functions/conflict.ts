/*
 * The rules of editing a record that more than one official can change, with no React (the node test
 * runs this file as it is). A form is opened on a record at some `revision`; that revision, the one
 * the person SAW, is what the write sends back. If the record moved on (the server answers `aborted`
 * with `stale_revision`, or the record read again shows another revision before the person pressed
 * save) nothing is written and the person is told "This changed while you were editing": what they
 * typed is kept, they load the current version, look at it, and decide again. Loading the current
 * version is also a new intent, so the form takes a new idempotency key: the retry is another
 * decision on another record, and the same key with another body would be refused as a reuse.
 *
 * The state is one value so a screen cannot get it half right:
 *   baseline  the revision the person last saw (`undefined`: the record has none, whatever is current)
 *   stale     the server said the baseline is old
 */

export interface EditGuard {
  baseline: string | undefined;
  stale: boolean;
}

/** What happens to a form on a record: the write failed, the record was loaded again, the write was saved. */
export type EditEvent =
  | { type: "write_failed"; error: unknown }
  | { type: "reloaded"; revision: string | undefined }
  /** The write went through and its answer carries the record's new revision: that is the one now seen. */
  | { type: "saved"; revision: string | undefined };

export interface EditStep {
  state: EditGuard;
  /** The form's idempotency key is renewed: what the person decides next is a new intent. */
  renewIntent: boolean;
}

export const startGuard = (revision: string | undefined): EditGuard => ({
  baseline: revision,
  stale: false,
});

/** A stale revision: `aborted`, with the reason `stale_revision` or none (a bare 409 / 412). */
export function isStaleRevision(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: unknown; reason?: unknown; kind?: unknown };
  if (e.kind === "cancelled") return false;
  return e.code === "aborted" && (e.reason === undefined || e.reason === "stale_revision");
}

export function stepGuard(state: EditGuard, event: EditEvent): EditStep {
  switch (event.type) {
    case "write_failed":
      // Only a stale revision changes the guard; every other failure leaves the form as it was.
      return {
        state: isStaleRevision(event.error) ? { ...state, stale: true } : state,
        renewIntent: false,
      };
    case "reloaded":
      return { state: { baseline: event.revision, stale: false }, renewIntent: true };
    case "saved":
      // Our own write moved the record on: the form works on the version it just made. A write
      // whose answer carries no revision leaves the guard as it was.
      return {
        state: event.revision === undefined ? state : { baseline: event.revision, stale: false },
        renewIntent: false,
      };
  }
}

/**
 * The record moved on under the form: the server said so, or the record as it reads now carries
 * another revision than the one the person saw. A record that has no revision never drifts.
 */
export function changedUnder(state: EditGuard, current: string | undefined): boolean {
  if (state.stale) return true;
  return state.baseline !== undefined && current !== undefined && current !== state.baseline;
}

/** The revision a write sends: the one the person saw, never the one a background read brought in. */
export const revisionToSend = (state: EditGuard): string | undefined => state.baseline;

/** The write's field: `{ revision }` when the record has one, nothing when it has none. */
export const withRevision = (state: EditGuard): { revision?: string } =>
  state.baseline === undefined ? {} : { revision: state.baseline };
