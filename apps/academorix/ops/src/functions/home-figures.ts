import type { HealthSignalKind } from "./dashboard.function.ts";

/*
 * The Ops home's drawn parts (board OpsHome, ACA-2632 client part), worked out from reads the
 * operator API already gives: failed payments from the subscriptions list, where each "Needs an
 * operator" row leads, and the newest releases from the "Live now" read behind Releases. Pure.
 * Nothing is estimated: sign-ins, the request and error series and per-service uptime are not read
 * by the server yet, so the home does not show them.
 */

const DAY = 86_400_000;

/** A payment that failed within this many days counts on the home's "Failed payments" tile. */
export const FAILED_PAYMENT_DAYS = 30;

export interface PaymentLike {
  lastPaymentFailedAt: string | null;
}

/**
 * Academies whose last subscription payment failed in the last `FAILED_PAYMENT_DAYS` days. The
 * read carries the last failure per academy, not every attempt, so this counts academies.
 */
export function failedPaymentAcademies(subs: readonly PaymentLike[], now: number): number {
  const from = now - FAILED_PAYMENT_DAYS * DAY;
  return subs.filter((s) => {
    if (!s.lastPaymentFailedAt) return false;
    const at = Date.parse(s.lastPaymentFailedAt);
    return !Number.isNaN(at) && at >= from && at <= now;
  }).length;
}

/** The Ops page that deals with each health signal on the home's "Needs an operator" list. */
export const SIGNAL_TARGET = {
  failed_deliveries: "/jobs",
  failed_jobs: "/jobs",
  overdue_queue: "/jobs",
  maintenance: "/announcements",
  review_seed_failed: "/health",
  deliveries_unavailable: "/health",
} as const satisfies Record<HealthSignalKind, string>;

export interface ReleaseEntryLike {
  kind: string;
  version: string | null;
  at: string | null;
}

export interface ReleaseSourceLike<E extends ReleaseEntryLike> {
  state: "ok" | "not_connected" | "unavailable";
  entries: readonly E[];
}

/** How many releases the home lists before "All releases". */
export const RECENT_RELEASES = 4;

/**
 * The newest releases across every connected source (App Store, Google Play, the web Workers, EAS
 * Update), newest first. A line with no version or no time is left out: the home names a release
 * by its version and says when it went out.
 */
export function recentReleases<E extends ReleaseEntryLike>(
  sources: readonly ReleaseSourceLike<E>[],
  limit = RECENT_RELEASES,
): E[] {
  const timed: { entry: E; at: number }[] = [];
  for (const s of sources) {
    if (s.state !== "ok") continue;
    for (const e of s.entries) {
      if (!e.version || !e.at) continue;
      const at = Date.parse(e.at);
      if (!Number.isNaN(at)) timed.push({ entry: e, at });
    }
  }
  return timed
    .sort((a, b) => b.at - a.at)
    .slice(0, Math.max(0, limit))
    .map((x) => x.entry);
}
