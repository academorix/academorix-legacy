/**
 * Closure stages shown to the owner (docs/policies/tenant-erasure.md). Only what
 * `GET /tenancy/close` answers: status, closingAt, eraseAfter. No receipt or certificate is
 * made here; those are the server's to produce.
 */
export type ErasureStageKey = "closing" | "erasing" | "erased";
export type ErasureStageState = "done" | "current" | "upcoming";

export interface ErasureStage {
  key: ErasureStageKey;
  state: ErasureStageState;
  /** ISO date the server gave for this stage, when it gave one. */
  at: string | null;
}

const ORDER: ErasureStageKey[] = ["closing", "erasing", "erased"];

export function erasureStages(closure: {
  status: string;
  closingAt: string | null;
  eraseAfter: string | null;
}): ErasureStage[] | null {
  const at = ORDER.indexOf(closure.status as ErasureStageKey);
  if (at < 0) return null;
  const dates: Record<ErasureStageKey, string | null> = {
    closing: closure.closingAt,
    erasing: closure.eraseAfter,
    erased: null,
  };
  return ORDER.map((key, i) => ({
    key,
    at: dates[key],
    // `erased` is final: it is done, not "current".
    state: i < at || (i === at && key === "erased") ? "done" : i === at ? "current" : "upcoming",
  }));
}
