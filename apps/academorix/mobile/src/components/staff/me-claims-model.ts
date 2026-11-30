/*
 * Whose claims the Me tab may show (HIGH RISK, staff finance data; AGENTS.md rule 5). An expense
 * claim (`ExpenseView`) names its submitter by display name only, and two people can share one
 * name, so the client never matches claims to a person by name. The server says whose they are in
 * one way: `GET /finance/expenses` answers a holder of `expenses.submit` WITHOUT `expenses.view`
 * with that caller's own claims only; a holder of `expenses.view` gets the academy's (scoped)
 * claims. Each claim now carries the server's `mine` flag and `submittedById` (ACA-763), but
 * showing a viewer's own claims from the academy-wide read waits for the owner's or lead's
 * confirmation, so the block still reads and shows claims only from the server-scoped read; for
 * anyone with the academy-wide read it is hidden. No React or native import here.
 */

import { isNotAvailable } from "@academorix/api";

import { errorKind } from "@/src/components/ui/error-kind";

export type MeClaimsScope = "own" | "hidden";

/**
 * The two grants that decide own-or-all, read at ANY scope (MV7). The server answers `GET
 * /finance/expenses` from the caller's grants wherever they hold them, not only at the scope the
 * phone is viewing: a member who may view expenses at another scope gets that scope's claims too.
 * So the client reads both with scope `null` (can-anywhere), the same question the server asks, and
 * never from the active scope alone, which would call a colleague's claims "Your expense claims".
 */
export function claimGrants(can: (permission: string, scope: null) => boolean): {
  canView: boolean;
  canSubmit: boolean;
} {
  return { canView: can("expenses.view", null), canSubmit: can("expenses.submit", null) };
}

export function meClaimsScope(g: {
  canView: boolean;
  canSubmit: boolean;
  moduleOn: boolean;
}): MeClaimsScope {
  return g.moduleOn && g.canSubmit && !g.canView ? "own" : "hidden";
}

/** The claims to show: everything the caller-scoped read returned, nothing in any other scope. */
export function ownClaims<T>(rows: readonly T[], scope: MeClaimsScope): readonly T[] {
  return scope === "own" ? rows : [];
}

/**
 * What the Me tab's claims card shows while the scoped read runs (verdict F41). An optional block:
 * `hidden` when the module is off, the member has no own-claims read, or the server refused it
 * (not available, not allowed, not found: a fact about the person, not a fault, so no alert);
 * `error` only for a real failure (no connection, a server error), which keeps the small notice
 * with Try again; `pending` while it loads (nothing drawn, no skeleton); `ready` with the claims.
 */
export type MeClaimsView = "hidden" | "pending" | "error" | "ready";

export function meClaimsView(
  scope: MeClaimsScope,
  q: { data: unknown; isError: boolean; error: unknown },
  online: boolean,
): MeClaimsView {
  if (scope !== "own") return "hidden";
  if (q.data !== undefined) return "ready";
  if (!q.isError) return "pending";
  if (isNotAvailable(q.error)) return "hidden";
  const kind = errorKind(q.error, online);
  return kind === "forbidden" || kind === "notFound" ? "hidden" : "error";
}
