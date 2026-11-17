import type { InspectorHome, VisitChecklist } from "@academorix/oversight-api";

/*
 * The visit pack: what the inspector app keeps on the phone to work with no connection. The contract
 * has no pack call, so a pack is the visit's own read (`getVisitChecklist`: the checklist, the academy's
 * standing, the adult who meets the inspector, the severity rules) taken when the app is online and
 * kept in the browser's own storage (IndexedDB), beside the day (`getInspectorHome`). Nothing about a
 * child is in it, because nothing about a child is in the read. It is not encrypted: the phone's own
 * lock and the app's sign-out rule (nothing is signed out while items wait, and what is on the phone is
 * forgotten when the person signs out) protect it.
 *
 * Pure, so the node test runs this file as it is.
 *
 *   expiry   a pack is good until the end of its visit's day plus a week (the visit may be finished late)
 *   purge    7 days after the visit was closed; at the expiry; and on the next sync when the visit is no
 *            longer in the caller's day or next visits although it is today or later (cancelled, or
 *            given to another inspector)
 *   read     a pack older than `STALE_PACK_MS` is still used offline and is said to be old
 */

export const DAY_MS = 24 * 3_600_000;
export const PACK_KEEP_AFTER_CLOSE_MS = 7 * DAY_MS;
export const PACK_KEEP_AFTER_DAY_MS = 7 * DAY_MS;
/** How often the packs are asked again while the app is open and online. */
export const SYNC_EVERY_MS = 10 * 60_000;
/** A pack this old is shown with its age. */
export const STALE_PACK_MS = 12 * 3_600_000;

export interface PackRecord {
  ownerId: string;
  inspectionId: string;
  /** The visit's day (`YYYY-MM-DD`). */
  date: string;
  /** The checklist as it was read. */
  checklist: VisitChecklist;
  downloadedAt: number;
  expiresAt: number;
  /** When the app first saw the visit closed (ms). */
  closedAt?: number;
}

/** The day's end in the authority's time is not known to a pure file: the UTC day's end is the bound (a few hours of slack either way is harmless). */
export function packExpiry(visitDate: string): number {
  const start = Date.parse(`${visitDate}T00:00:00Z`);
  return (Number.isNaN(start) ? 0 : start) + DAY_MS + PACK_KEEP_AFTER_DAY_MS;
}

/** A pack made from a read: it remembers when the visit was first seen closed. */
export function makePack(
  ownerId: string,
  checklist: VisitChecklist,
  now: number,
  before?: PackRecord,
): PackRecord {
  const date = checklist.inspection.date;
  const closed = checklist.state === "closed";
  return {
    ownerId,
    inspectionId: checklist.inspection.id,
    date,
    checklist,
    downloadedAt: now,
    expiresAt: packExpiry(date),
    ...(closed ? { closedAt: before?.closedAt ?? now } : {}),
  };
}

export type PurgeReason = "expired" | "closed_long_ago" | "cancelled_or_reassigned";

/**
 * Whether a pack is forgotten now. `listed` is the visits of the caller's last good sync (today's and
 * the next ones), or `null` when there has been none (nothing is decided from a list that was not read).
 */
export function purgeReason(
  pack: PackRecord,
  now: number,
  today: string,
  listed: ReadonlySet<string> | null,
): PurgeReason | null {
  if (pack.expiresAt <= now) return "expired";
  if (pack.closedAt !== undefined && pack.closedAt + PACK_KEEP_AFTER_CLOSE_MS <= now)
    return "closed_long_ago";
  // A visit of today or later that the caller's own list no longer holds is cancelled or reassigned.
  if (listed && pack.date >= today && !listed.has(pack.inspectionId))
    return "cancelled_or_reassigned";
  return null;
}

/** The visit ids a sync asks the pack of: today's stops and the next visits, never a cancelled one. */
export function visitsToPack(home: Pick<InspectorHome, "visits" | "next">): string[] {
  const ids = new Set<string>();
  for (const stop of home.visits)
    if (stop.inspection.status !== "cancelled") ids.add(stop.inspection.id);
  for (const visit of home.next) if (visit.status !== "cancelled") ids.add(visit.id);
  return [...ids];
}

/** The ids the caller's day and next list holds (the sync's own list of visits that are theirs). */
export function listedVisits(home: Pick<InspectorHome, "visits" | "next">): Set<string> {
  return new Set([
    ...home.visits.filter((s) => s.inspection.status !== "cancelled").map((s) => s.inspection.id),
    ...home.next.filter((v) => v.status !== "cancelled").map((v) => v.id),
  ]);
}

/** The words of how old a pack is: `fresh` while recent, otherwise `old` with its age in hours. */
export function packAge(
  pack: Pick<PackRecord, "downloadedAt">,
  now: number,
): { stale: boolean; hours: number } {
  const age = Math.max(0, now - pack.downloadedAt);
  return { stale: age > STALE_PACK_MS, hours: Math.floor(age / 3_600_000) };
}
