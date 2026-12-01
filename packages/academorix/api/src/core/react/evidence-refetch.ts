/*
 * When a case-evidence link is read again (CN-26). The link is a signed address that lives about five minutes, so a screen that
 * stays open re-signs it every four. A link that could NOT be read (the file is not found, still being scanned, or the reader may
 * not open it) is never retried on a timer: polling a route that says "not found" only repeats the refusal, and a short interval
 * here once looked like a 5-second poll in the audit. The person reloads the case, or the screen refetches when it mounts again.
 */

/** Re-sign a good link this often (ms): inside the signature's life, far from a poll. */
export const EVIDENCE_RESIGN_MS = 4 * 60_000;

/** The refetch interval for a link in this state: `false` (never) once the read failed, else the re-sign time. */
export function evidenceRefetchInterval(state: {
  status: "pending" | "error" | "success";
}): number | false {
  return state.status === "error" ? false : EVIDENCE_RESIGN_MS;
}
