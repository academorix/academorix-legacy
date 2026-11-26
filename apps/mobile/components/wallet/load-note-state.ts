export type LoadNoteState = "checking" | "failed" | null;

/**
 * The note a query owes: failed beats checking; an answered query owes none. A read that is paused
 * (the phone is offline and it has never loaded) cannot be "checking" for ever: it says it could not
 * check, with a retry. A switched-off module (`notAvailable`) is a fact about the academy, not a
 * fault, so it owes no note either.
 */
export function loadNoteState(q: {
  isPending: boolean;
  isError: boolean;
  data: unknown;
  fetchStatus?: "fetching" | "paused" | "idle";
  notAvailable?: boolean;
}): LoadNoteState {
  if (q.data !== undefined || q.notAvailable) return null;
  if (q.isError) return "failed";
  if (q.isPending) return q.fetchStatus === "paused" ? "failed" : "checking";
  return null;
}
