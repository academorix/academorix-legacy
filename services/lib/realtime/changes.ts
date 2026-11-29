import { warn } from "encore.dev/log";

import type { RecordChangedV1 } from "../../platform/live/src/infra/topics";

/*
 * Joining live tables from an owner's write path — one line after the write commits:
 *
 *   await announce(recordChanged.publish(recordChange(tenantId, row.scopePath, "athlete", row.id, "update")));
 *
 * `recordChanged` is the Topic from `live/events.ts` (the only thing imported from there).
 * The message carries ids only. A failed publish never fails the write: the change is already
 * committed, and a missed notice only means a table refreshes on its next fetch instead of now.
 */

export type RecordChangeOp = RecordChangedV1["op"];

/** A `record-changed` v1 message. `tenantId` from AuthData; `scopePath` from the stored row. */
export function recordChange(
  tenantId: string,
  scopePath: string,
  resource: string,
  id: string,
  op: RecordChangeOp,
  at: Date = new Date(),
): RecordChangedV1 {
  return { version: 1, tenantId, scopePath, resource, id, op, at: at.toISOString() };
}

/**
 * A member-targeted notice: only that user's own connections in the tenant hear it (the inbox
 * badge, a payer's invoices). Ids only; the client refetches through the owner's API.
 */
export function memberChange(
  tenantId: string,
  userId: string,
  resource: string,
  id: string,
  op: RecordChangeOp,
  at: Date = new Date(),
): RecordChangedV1 {
  return { ...recordChange(tenantId, "member", resource, id, op, at), userId };
}

/** Await a change-notice publish without letting it fail the request. */
export async function announce(publish: Promise<unknown>): Promise<void> {
  try {
    await publish;
  } catch (e) {
    warn("record-changed publish failed; tables refresh on their next fetch", {
      error: String(e),
    });
  }
}
