import { createHash } from "node:crypto";

import { fromPublicId, toPublicId, withTenant } from "../../../lib/db";
import { scheduling } from "~encore/clients";

import { systemActor, writeOp } from "../op";
import { getOrm } from "../orm";
import { applySuspensionRelease, suspendedReservations } from "./consumption";

/*
 * Spec 058 E.40: a membership suspended by dunning stops funding the sessions it had already
 * reserved. Daily after dunning, for each academy: the live bookings drawing on a suspended
 * membership's allowance → scheduling says which are still ahead → their funding is released
 * (units back, frozen with the allowance; never forfeited) → scheduling cancels the bookings, so
 * the seats free up and the family sees them gone. Each step is idempotent, so a failed run is
 * simply finished by the next day's. Reinstatement (E.40, billing.ts) restores the units; the
 * family books again.
 */

/** A stable op-key part for a set of bookings, whatever its size or order. */
export const bookingSetKey = (ids: readonly string[]) =>
  createHash("sha256")
    .update([...ids].sort().join(","))
    .digest("hex")
    .slice(0, 40);

export const SUSPENSION_REASON = "Membership suspended for an unpaid invoice";

export async function releaseSuspendedReservations(tenantId: string, day: string): Promise<number> {
  const candidates = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    suspendedReservations(em),
  );
  if (!candidates.length) return 0;
  const { bookingIds } = await scheduling.futureBookingsInternal({
    tenantId,
    bookingIds: candidates.map((b) => toPublicId("sessionBooking", b)),
  });
  if (!bookingIds.length) return 0;
  const released = await writeOp(
    systemActor(tenantId, "Dunning"),
    {
      op: "suspensionRelease",
      // A digest: the op key allows only [A-Za-z0-9_.:-] and 160 characters.
      key: `suspension-release:${day}:${bookingSetKey(bookingIds)}`,
      request: { bookingIds },
    },
    (tx) =>
      applySuspensionRelease(
        tx,
        bookingIds.map((b) => fromPublicId("sessionBooking", b)),
      ),
  );
  await scheduling.cancelBookingsInternal({ tenantId, bookingIds, reason: SUSPENSION_REASON });
  return released;
}
