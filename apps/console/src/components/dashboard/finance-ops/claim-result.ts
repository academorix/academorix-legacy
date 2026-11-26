import type { CommerceBulkResult } from "@academorix/api";

/*
 * The expense bulk calls (decide, pay) answer per claim and do not throw when the server refuses a
 * claim. A single-claim action must not read that as done: the refusal becomes the error the
 * action runner shows, in the server's own words (lead verdict X13).
 *
 * The error carries the code `failed_precondition`, as a refusal from the server does: the toast
 * (platform/errors.ts `failureSentence`) shows a refusal's own words, while an error with no code
 * reads as "something went wrong" and loses the reason.
 */
export class ClaimRefused extends Error {
  readonly code = "failed_precondition" as const;
  constructor(message: string) {
    super(message);
    this.name = "ClaimRefused";
  }
}

export async function claimOrThrow(call: Promise<CommerceBulkResult>): Promise<CommerceBulkResult> {
  const r = await call;
  if (r.failed.length)
    throw new ClaimRefused([...new Set(r.failed.map((f) => f.message))].join("; "));
  return r;
}
