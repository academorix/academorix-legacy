/*
 * The staff Today's decisions, pure (no React) so they are tested without React Native: whether
 * the incidents tile shows (the Incidents tab's rule: module on and a manager), what number each
 * tile carries (null while loading, so a skeleton shows; undefined hides the tile), and which
 * headline the poster says (checking, requests waiting, unread alerts, or all clear). Counts only.
 */
import type { IncidentStatus } from "@academorix/domain";

import { openIncidentCount } from "@/lib/staff";

/** The incidents tile and its query follow the same rule as the Incidents tab. */
export const showIncidentsTile = (moduleOn: boolean, isManager: boolean): boolean =>
  moduleOn && isManager;

export type PosterHeadline = "checking" | "waiting" | "alerts" | "allClear";

/** The poster's headline: requests first, then unread alerts, else "all caught up". */
export function posterHeadline(p: {
  hasRequests: boolean;
  /** null while the requests load. */
  waiting: number | null;
  unread: number | null;
}): PosterHeadline {
  if (p.hasRequests && p.waiting === null) return "checking";
  if (p.hasRequests && p.waiting && p.waiting > 0) return "waiting";
  if (p.unread && p.unread > 0) return "alerts";
  return "allClear";
}

export function staffTodayModel(i: {
  /** How many request queries are switched on (approvals, expenses); 0 hides the whole block. */
  requestQueries: number;
  requestsLoading: boolean;
  requestCount: number;
  showIncidents: boolean;
  incidents: readonly { status: IncidentStatus }[] | undefined;
  unread: number | null;
}) {
  const hasRequests = i.requestQueries > 0;
  // undefined hides the tile, null shows its skeleton.
  const waiting = hasRequests ? (i.requestsLoading ? null : i.requestCount) : undefined;
  const open = i.showIncidents && i.incidents ? openIncidentCount(i.incidents) : null;
  return {
    hasRequests,
    waiting,
    incidents: i.showIncidents ? open : undefined,
    headline: posterHeadline({ hasRequests, waiting: waiting ?? null, unread: i.unread }),
  };
}

/** A tile's accessible name: the bare word while its count loads, else "3 requests". */
export const tileLabel = (count: number | null, label: string): string =>
  count === null ? label : `${count} ${label}`;
