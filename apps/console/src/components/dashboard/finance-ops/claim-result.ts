import type { CommerceBulkResult } from "@academorix/api";

/*
 * The expense bulk calls (decide, pay) answer per claim and do not throw when the server refuses a
 * claim. A single-claim action must not read that as done: the refusal becomes the error the
 * action runner shows, in the server's own words (lead verdict X13).
 */
export async function claimOrThrow(call: Promise<CommerceBulkResult>): Promise<CommerceBulkResult> {
  const r = await call;
  if (r.failed.length) throw new Error([...new Set(r.failed.map((f) => f.message))].join("; "));
  return r;
}
