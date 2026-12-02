import type { BackgroundJob, Notification } from "@academorix/domain";

/*
 * Activity's rules (R1-08), plain and tested: how Needs you is ordered, how a deadline reads, what
 * Updates keeps, how alike jobs are grouped, and what the two row keys may do. A key only ever files
 * the row away (E) or marks it read (H); an inline action (Going, Pay, Acknowledge) is never
 * bound to a key or a swipe, because some of them reach families or move money.
 */

export type ActivityTab = "needs-you" | "jobs" | "updates";
export const ACTIVITY_TABS: readonly ActivityTab[] = ["needs-you", "jobs", "updates"];

const DAY = 86_400_000;
/** Updates are kept for 30 days. */
export const UPDATES_KEPT_DAYS = 30;

const time = (iso: string | null | undefined): number => (iso ? Date.parse(iso) || 0 : 0);

export type DeadlineState = "overdue" | "soon" | "later";

/** Where a deadline stands: overdue, within a day, or later; null when the item has none. */
export function deadlineState(
  deadline: string | null | undefined,
  now: number,
): DeadlineState | null {
  const at = time(deadline);
  if (!at) return null;
  if (at < now) return "overdue";
  return at - now <= DAY ? "soon" : "later";
}

/** Needs you, most urgent first: items with a deadline by date (overdue first), then the rest, newest first. */
export function sortNeedsYou<T extends Pick<Notification, "deadline" | "createdAt">>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    const da = time(a.deadline);
    const db = time(b.deadline);
    if (da && db) return da - db;
    if (da) return -1;
    if (db) return 1;
    return time(b.createdAt) - time(a.createdAt);
  });
}

/** What still waits: not archived, and not already answered. */
export function waitingItems<T extends Pick<Notification, "archivedAt" | "actedWith">>(
  items: readonly T[],
): T[] {
  return items.filter((n) => n.archivedAt === null && n.actedWith === null);
}

/** Updates kept for the last 30 days, newest first; archived ones left out. */
export function recentUpdates<T extends Pick<Notification, "createdAt" | "archivedAt">>(
  items: readonly T[],
  now: number,
  days = UPDATES_KEPT_DAYS,
): T[] {
  return items
    .filter((n) => n.archivedAt === null && now - time(n.createdAt) <= days * DAY)
    .sort((a, b) => time(b.createdAt) - time(a.createdAt));
}

export interface JobCluster {
  kind: BackgroundJob["kind"];
  jobs: BackgroundJob[];
}

/** Jobs of the same kind side by side, in the order their first job appears. */
export function clusterJobs(jobs: readonly BackgroundJob[]): JobCluster[] {
  const out: JobCluster[] = [];
  for (const j of jobs) {
    const c = out.find((x) => x.kind === j.kind);
    if (c) c.jobs.push(j);
    else out.push({ kind: j.kind, jobs: [j] });
  }
  return out;
}

export type RowKeyAction = "archive" | "read";

/**
 * The row keys: E files the row away, H marks it read. Anything else, a modifier, or a key typed in a
 * field is ignored. There is no key for an inline action.
 */
export function rowKeyAction(e: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}): RowKeyAction | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  const k = e.key.toLowerCase();
  if (k === "e") return "archive";
  if (k === "h") return "read";
  return null;
}
