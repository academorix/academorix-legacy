/**
 * Closure stages and erasure receipts shown to the owner (apps/academorix/help/src/internal/policies/tenant-erasure.md). Only
 * what `GET /tenancy/close` answers: status, closingAt, eraseAfter, each service's receipt and,
 * for the owner who closed the academy, the certificate of erasure (ACA-854). Nothing is worked
 * out here that the server did not say.
 */
export type ErasureStageKey = "closing" | "erasing" | "erased";
export type ErasureStageState = "done" | "current" | "upcoming";

export interface ErasureStage {
  key: ErasureStageKey;
  state: ErasureStageState;
  /** ISO date the server gave for this stage, when it gave one. */
  at: string | null;
}

export interface ClosureReceiptView {
  service: string;
  handledAt: string;
  retained: string[];
}

export interface ClosureView {
  status: string;
  closingAt: string | null;
  eraseAfter: string | null;
  receipts?: ClosureReceiptView[];
  expectedServices?: number;
  certificateFileId?: string | null;
  certificateIssuedAt?: string | null;
}

const ORDER: ErasureStageKey[] = ["closing", "erasing", "erased"];

const latest = (receipts: readonly ClosureReceiptView[]): string | null =>
  receipts.reduce<string | null>((m, r) => (m && m > r.handledAt ? m : r.handledAt), null);

export function erasureStages(closure: ClosureView): ErasureStage[] | null {
  const at = ORDER.indexOf(closure.status as ErasureStageKey);
  if (at < 0) return null;
  const dates: Record<ErasureStageKey, string | null> = {
    closing: closure.closingAt,
    erasing: closure.eraseAfter,
    // Erased when the last service reported: the latest receipt the server gave.
    erased: closure.status === "erased" ? latest(closure.receipts ?? []) : null,
  };
  return ORDER.map((key, i) => ({
    key,
    at: dates[key],
    // `erased` is final: it is done, not "current".
    state: i < at || (i === at && key === "erased") ? "done" : i === at ? "current" : "upcoming",
  }));
}

/** The receipts so far, by service name, with how many of how many; null before erasure. */
export function erasureReceipts(
  closure: ClosureView,
): { done: number; total: number; rows: ClosureReceiptView[] } | null {
  if (closure.status !== "erasing" && closure.status !== "erased") return null;
  const rows = [...(closure.receipts ?? [])].sort((a, b) => a.service.localeCompare(b.service));
  return { done: rows.length, total: Math.max(closure.expectedServices ?? 0, rows.length), rows };
}
