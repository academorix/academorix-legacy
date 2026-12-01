// Academorix file contract:
// Purpose: The daily Footbar reconcile's rules, pure: which recent sessions are missing, how much of the weekly request budget it may spend, and the run over injected ports (ACA-2983).
// Boundary: what webhook-reconcile.function declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

/*
 * The polling fallback for dropped stale webhook events (ACA-2983, follows ACA-2952).
 *
 * With `wearables.webhookAuthV2` on, a delivery whose `event_time` is older than the replay window
 * is acked and dropped, and Footbar never sends it again, so a delayed delivery lost that session.
 * The intake now counts each stale drop on the Footbar user's `footbar_users` rows
 * (`stale_events`, `stale_since`); once a day the reconcile reads those users' newest sessions
 * through the API and imports any that are missing. It is idempotent: `importSession` upserts on
 * `(connection, external id)`, the same key a webhook import uses.
 *
 * The Discovery tier allows 100 database requests a WEEK for every academy together, so the
 * reconcile is data-driven (it only looks at users with a counted stale drop; nothing is polled
 * for a healthy link) and budget-aware (it stops while `RECONCILE_BUDGET_RESERVE` requests stay
 * free for webhook re-fetches and first syncs). A link it could not finish keeps its marker and
 * is tried again the next day.
 *
 * Not covered, on purpose: a missed `update` or `destroy` for a session we already hold, and a
 * session that fell off the newest list page. Nothing here logs a body, a token or a value.
 */

/** Sessions that started before this many days ago are not looked for. */
export const RECONCILE_LOOKBACK_DAYS = 14;

/** Most links settled in one run. */
export const RECONCILE_MAX_LINKS = 10;

/** Most missing sessions fetched in full for one link in one run. */
export const RECONCILE_MAX_DETAILS = 5;

/** Weekly requests the reconcile leaves free for webhook re-fetches and first syncs. */
export const RECONCILE_BUDGET_RESERVE = 25;

/** A link with a counted stale drop. */
export interface ReconcileLink {
  externalUserId: string;
  connectionId: string;
  tenantId: string;
  /** `stale_events` as read; subtracted on settle, so a drop that arrives meanwhile is kept. */
  staleEvents: number;
}

/** One session of the Footbar list, reduced to what the reconcile reads. */
export interface ListedSession {
  id: number;
  startDate: string;
}

/**
 * The listed sessions inside the look-back that the link does not hold yet, oldest first, split
 * into what this run may fetch (`fetch`, at most `allowance`) and what must wait (`later`).
 */
export function planMissing(
  listed: readonly ListedSession[],
  known: ReadonlySet<string>,
  nowMs: number,
  allowance: number,
): { fetch: number[]; later: number[] } {
  const since = nowMs - RECONCILE_LOOKBACK_DAYS * 86_400_000;
  const missing = listed
    .filter((s) => {
      const at = Date.parse(s.startDate);
      return Number.isFinite(at) && at >= since && !known.has(String(s.id));
    })
    .sort((a, b) => Date.parse(a.startDate) - Date.parse(b.startDate))
    .map((s) => s.id);
  const take = Math.max(0, Math.min(allowance, RECONCILE_MAX_DETAILS));
  return { fetch: missing.slice(0, take), later: missing.slice(take) };
}

/**
 * How many full-session fetches the budget allows for one link. `remaining` is read AFTER the
 * list call, so that request is already counted; null = uncapped; none when it is at the reserve.
 */
export function detailAllowance(remaining: number | null): number {
  if (remaining === null) return RECONCILE_MAX_DETAILS;
  return Math.max(0, Math.min(RECONCILE_MAX_DETAILS, remaining - RECONCILE_BUDGET_RESERVE));
}

/** Whether a link may be looked at: the list call and at least one fetch must fit past the reserve. */
export function mayPoll(remaining: number | null): boolean {
  return remaining === null || remaining - RECONCILE_BUDGET_RESERVE >= 2;
}

export type ReconcileOutcome =
  | "reconciled"
  | "nothing_missing"
  | "partial"
  | "skipped_budget"
  | "skipped_family_consent"
  | "skipped_not_connected"
  | "failed";

/** The run's totals: counts only. */
export interface ReconcileSummary {
  checked: number;
  imported: number;
  reconciled: number;
  partial: number;
  skipped: number;
  failed: number;
}

/** The run's side effects, injected (the action passes the database, the Footbar client, the meter). */
export interface ReconcileDeps {
  now: () => number;
  /** Links with a counted stale drop inside the look-back, oldest first. */
  links: (limit: number) => Promise<ReconcileLink[]>;
  /** Weekly Footbar requests left (null = uncapped). */
  remainingBudget: () => Promise<number | null>;
  /** The athlete of a link that is still connected, or null. */
  connectedAthlete: (link: ReconcileLink) => Promise<string | null>;
  /** The academy's family consent for the athlete (nothing is read without it). */
  consented: (link: ReconcileLink, athleteId: string) => Promise<boolean>;
  /** The newest sessions of the link (one Footbar list call). */
  listSessions: (link: ReconcileLink) => Promise<ListedSession[]>;
  /** Which of these Footbar session ids the link already holds. */
  heldIds: (link: ReconcileLink, ids: readonly number[]) => Promise<ReadonlySet<string>>;
  /** Fetches one session in full and imports it (one Footbar call). */
  importOne: (link: ReconcileLink, athleteId: string, sessionId: number) => Promise<void>;
  /** Clears the link's counted drops (the `staleEvents` that were read). */
  settle: (link: ReconcileLink) => Promise<void>;
  /** A link that failed: the error's name only. */
  onFailure?: (link: ReconcileLink, error: string) => void;
}

/** One link. Returns the outcome and how many sessions were imported. */
export async function reconcileLink(
  link: ReconcileLink,
  deps: ReconcileDeps,
): Promise<{ outcome: ReconcileOutcome; imported: number }> {
  const athleteId = await deps.connectedAthlete(link);
  if (!athleteId) {
    await deps.settle(link);
    return { outcome: "skipped_not_connected", imported: 0 };
  }
  if (!(await deps.consented(link, athleteId))) {
    await deps.settle(link);
    return { outcome: "skipped_family_consent", imported: 0 };
  }
  if (!mayPoll(await deps.remainingBudget())) return { outcome: "skipped_budget", imported: 0 };
  const listed = await deps.listSessions(link);
  const inWindow = listed.map((s) => s.id);
  const known = await deps.heldIds(link, inWindow);
  const allowance = detailAllowance(await deps.remainingBudget());
  const plan = planMissing(listed, known, deps.now(), allowance);
  let imported = 0;
  for (const id of plan.fetch) {
    await deps.importOne(link, athleteId, id);
    imported += 1;
  }
  if (plan.later.length) return { outcome: "partial", imported };
  await deps.settle(link);
  return { outcome: imported ? "reconciled" : "nothing_missing", imported };
}

/** The daily run: each link on its own, so one failure never stops the others. */
export async function runReconcile(deps: ReconcileDeps): Promise<ReconcileSummary> {
  const out: ReconcileSummary = {
    checked: 0,
    imported: 0,
    reconciled: 0,
    partial: 0,
    skipped: 0,
    failed: 0,
  };
  for (const link of await deps.links(RECONCILE_MAX_LINKS)) {
    out.checked += 1;
    try {
      const r = await reconcileLink(link, deps);
      out.imported += r.imported;
      if (r.outcome === "reconciled" || r.outcome === "nothing_missing") out.reconciled += 1;
      else if (r.outcome === "partial") out.partial += 1;
      else out.skipped += 1;
    } catch (e) {
      out.failed += 1;
      deps.onFailure?.(link, e instanceof Error ? e.name : "error");
    }
  }
  return out;
}
