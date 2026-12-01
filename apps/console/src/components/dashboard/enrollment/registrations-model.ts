import type { RegistrationStatus } from "@academorix/domain";

/*
 * The registrations review queue (RegistrationReview board, ACA-2646 wave 1): the three tabs
 * (To review, Waitlisted, Decided) with their counts, the queue's search and order (newest
 * first), the age of a request ("1 hour", "3 days") and which request the address opens.
 * Pure, so the page and its tests share one answer.
 */

export const QUEUE_TABS = ["review", "waitlisted", "decided"] as const;
export type QueueTab = (typeof QUEUE_TABS)[number];

/** What the queue reads from a request. */
export interface QueueRow {
  id: string;
  status: RegistrationStatus;
  submittedAt: string;
  child: { firstName: string; lastName: string };
  guardian: { firstName: string; lastName: string };
  preferredTeamName: string | null;
  resultTeamName: string | null;
}

/** The tab a request sits in: open requests to review, the waitlist, and every decided one. */
export function tabOf(status: RegistrationStatus): QueueTab {
  if (status === "submitted" || status === "in_review") return "review";
  if (status === "waitlisted") return "waitlisted";
  return "decided";
}

export function tabCounts(rows: readonly Pick<QueueRow, "status">[]): Record<QueueTab, number> {
  const counts: Record<QueueTab, number> = { review: 0, waitlisted: 0, decided: 0 };
  for (const r of rows) counts[tabOf(r.status)] += 1;
  return counts;
}

/** The search box matches the child, the guardian or the team ("Child, guardian or team"). */
export function matchesQueueSearch(r: QueueRow, text: string): boolean {
  const needle = text.trim().toLowerCase();
  if (!needle) return true;
  return [
    `${r.child.firstName} ${r.child.lastName}`,
    `${r.guardian.firstName} ${r.guardian.lastName}`,
    r.preferredTeamName ?? "",
    r.resultTeamName ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

/** One tab's requests that match the search, newest first. */
export function queueRows<T extends QueueRow>(
  rows: readonly T[],
  tab: QueueTab,
  text: string,
): T[] {
  return rows
    .filter((r) => tabOf(r.status) === tab && matchesQueueSearch(r, text))
    .toSorted((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));
}

export interface RequestAge {
  unit: "minute" | "hour" | "day";
  value: number;
}

/** How long a request has waited, in its largest whole unit (at least one minute). */
export function requestAge(submittedAt: string, now: number): RequestAge {
  const minutes = Math.max(1, Math.floor((now - Date.parse(submittedAt)) / 60_000));
  if (minutes < 60) return { unit: "minute", value: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: "hour", value: hours };
  return { unit: "day", value: Math.floor(hours / 24) };
}

/** The oldest request still waiting for review, or null when none waits. */
export function oldestToReview(
  rows: readonly Pick<QueueRow, "status" | "submittedAt">[],
  now: number,
): RequestAge | null {
  const open = rows.filter((r) => tabOf(r.status) === "review");
  if (open.length === 0) return null;
  const oldest = open.reduce((a, b) =>
    Date.parse(a.submittedAt) <= Date.parse(b.submittedAt) ? a : b,
  );
  return requestAge(oldest.submittedAt, now);
}

/** The request id the address names (`…/enrollment/registrations/<id>`), or null on the queue. */
export function openRequestId(pathname: string): string | null {
  const m = /\/enrollment\/registrations\/([^/]+)\/?$/.exec(pathname);
  return m?.[1] ? decodeURIComponent(m[1]) : null;
}

/**
 * The request the wide layout shows beside the queue: the one the address names when it is in
 * the visible queue (or anywhere in the list, so a shared link still opens), else the first.
 */
export function shownRequestId(
  visible: readonly Pick<QueueRow, "id">[],
  all: readonly Pick<QueueRow, "id">[],
  fromAddress: string | null,
): string | null {
  if (fromAddress && all.some((r) => r.id === fromAddress)) return fromAddress;
  return visible[0]?.id ?? null;
}

/** Where the queue goes after a decision: the next request in it, else the one before. */
export function afterDecision(
  visible: readonly Pick<QueueRow, "id">[],
  decided: string,
): string | null {
  const at = visible.findIndex((r) => r.id === decided);
  if (at < 0) return visible[0]?.id ?? null;
  return visible[at + 1]?.id ?? visible[at - 1]?.id ?? null;
}
