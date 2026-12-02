// Academorix file contract:
// Purpose: epts view, part of this unit.
// Boundary: what epts-view declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import type { EntityManager } from "@mikro-orm/postgresql";

import { EptsRow, type Epts, type EptsSummary } from "../../../database/entities/entities";

/** An EPTS timeline as screens see it: status, cost and the stored aggregates (never raw rows). */
export interface EptsTimelineWire {
  status: "preparing" | "ready" | "failed";
  requestId: string;
  requestedBy: string;
  requestedAt: string;
  cost: { amountMinor: number; currency: string };
  retryAfterS: number | null;
  /** `distanceM` is extra to the contract (screens use the session's own distance). */
  summary: (Omit<EptsSummary, "distanceM"> & { distanceM?: number }) | null;
  /** Set on a failed fetch (the contract has no "failed": the client shows "no timeline"). */
  error?: string | null;
}

export function eptsWire(r: Epts): EptsTimelineWire {
  return {
    status: r.status === "ready" ? "ready" : r.status === "failed" ? "failed" : "preparing",
    requestId: r.id,
    requestedBy: r.requestedByName,
    requestedAt: r.createdAt.toISOString(),
    cost: { amountMinor: r.priceMinor, currency: r.currency },
    retryAfterS: r.retryAfterS ?? null,
    summary: r.status === "ready" ? (r.summary ?? null) : null,
    error: r.error ?? null,
  };
}

/** The latest confirmed request for a session (a bare quote isn't a timeline). */
export async function eptsView(
  em: EntityManager,
  wearableSessionId: string,
): Promise<EptsTimelineWire | null> {
  const r = await em.findOne(
    EptsRow,
    { wearableSessionId: wearableSessionId as never, status: { $ne: "quoted" } },
    { orderBy: { createdAt: "desc" } },
  );
  return r ? eptsWire(r) : null;
}
