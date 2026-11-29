/*
 * The closed words a failed job may carry. The provider's own failure text (and any error it
 * throws) is never stored, logged or returned: `failureCodeOf` maps it onto one of these.
 * Written as an explicit union (Encore's parser refuses `(typeof LIST)[number]` once an endpoint
 * type reaches it), with a type-level completeness check against the list.
 */
export type PortraitFailureCode =
  | "provider_failed"
  | "result_unusable"
  | "files_missing"
  | "timeout"
  | "credits_paused"
  | "ai_off"
  | "credits_unavailable";

export const PORTRAIT_FAILURE_CODES = [
  "provider_failed",
  "result_unusable",
  "files_missing",
  "timeout",
  "credits_paused",
  "ai_off",
  "credits_unavailable",
] as const satisfies readonly PortraitFailureCode[];

const _complete: [Exclude<PortraitFailureCode, (typeof PORTRAIT_FAILURE_CODES)[number]>] extends [
  never,
]
  ? true
  : false = true;
void _complete;

/**
 * Whether a failure is worth another attempt: the provider, the network or the credit ledger being
 * away, not the inputs. A credit pause or an AI switch that is off waits for a person.
 */
export const isRetryableFailure = (code: PortraitFailureCode): boolean =>
  code === "provider_failed" || code === "timeout" || code === "credits_unavailable";
