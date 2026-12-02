/*
 * The API key request log's pure rules (ACA-949): the word a status shows beside its number, so
 * colour is never the only signal.
 */

export type RequestOutcome = "succeeded" | "refused" | "failed";

/** 2xx / 3xx succeeded; 4xx refused (the caller's request); 5xx failed (ours). */
export function requestOutcome(status: number): RequestOutcome {
  if (status >= 500) return "failed";
  if (status >= 400) return "refused";
  return "succeeded";
}
