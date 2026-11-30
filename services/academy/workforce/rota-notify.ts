import { localDateOf } from "@academorix/domain";

import { workforceRotaPublished } from "./events";

/*
 * Tells the people a rota write touches (the `workforce-rota-published` topic, ids and counts only;
 * see events.ts). Two helpers, both no-ops for an empty list of people:
 *
 *   announcePublished(tenantId, staffIds, fromDate, toDate, shiftCount, key)
 *       a manager published draft shifts; `key` makes the message idempotent (the request's key).
 *   announceChange(tenantId, staffIds, shift: { id; version; startsAt: Date }, timeZone)
 *       a PUBLISHED shift was reassigned or cancelled: only `staffIds` (the people it touches) hear.
 */

/** A list without repeats or empty entries, in a stable order. */
const unique = (ids: readonly (string | null | undefined)[]): string[] =>
  [...new Set(ids.filter((x): x is string => typeof x === "string" && x.length > 0))].sort();

export async function announcePublished(
  tenantId: string,
  staffIds: readonly (string | null | undefined)[],
  fromDate: string,
  toDate: string,
  shiftCount: number,
  key: string,
): Promise<void> {
  const ids = unique(staffIds);
  if (ids.length === 0) return;
  await workforceRotaPublished.publish({
    version: 1,
    dedupeKey: `rota-published:${tenantId}:${key}`,
    tenantId,
    kind: "published",
    staffIds: ids,
    fromDate,
    toDate,
    shiftCount,
    occurredAt: new Date().toISOString(),
  });
}

export async function announceChange(
  tenantId: string,
  staffIds: readonly (string | null | undefined)[],
  shift: { id: string; version: number; startsAt: Date },
  timeZone: string,
): Promise<void> {
  const ids = unique(staffIds);
  if (ids.length === 0) return;
  const day = localDateOf(shift.startsAt, timeZone);
  await workforceRotaPublished.publish({
    version: 1,
    dedupeKey: `rota-changed:${shift.id}:${shift.version}`,
    tenantId,
    kind: "changed",
    staffIds: ids,
    fromDate: day,
    toDate: day,
    shiftCount: 1,
    occurredAt: new Date().toISOString(),
  });
}
