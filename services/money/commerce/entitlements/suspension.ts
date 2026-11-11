import { createHash } from "node:crypto";

import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { scheduling } from "~encore/clients";

import { systemActor, writeOp } from "../op";
import { getOrm } from "../orm";
import { applySuspensionRelease, recentSuspensions, suspendedBookingOwners } from "./consumption";

/*
 * Spec 058 E.40: a membership suspended by dunning stops funding the sessions it had already
 * reserved. Daily after dunning, for each academy: the live bookings drawing on a suspended
 * membership's allowance → scheduling says which are still ahead → their funding is released
 * (units back, frozen with the allowance; never forfeited) → scheduling cancels the bookings, so
 * the seats free up and the family sees them gone. Each step is idempotent, so a failed run is
 * simply finished by the next day's. Reinstatement (E.40, billing.ts) restores the units; the
 * family books again.
 *
 * The payer is told once per suspension (`membership-suspended`, mandatory email + push through
 * notifications): the membership is on hold and N booked sessions were cancelled (N may be 0).
 */

/** A stable op-key part for a set of bookings, whatever its size or order. */
export const bookingSetKey = (ids: readonly string[]) =>
  createHash("sha256")
    .update([...ids].sort().join(","))
    .digest("hex")
    .slice(0, 40);

export const SUSPENSION_REASON = "Membership suspended for an unpaid invoice";

export async function releaseSuspendedReservations(tenantId: string, day: string): Promise<number> {
  const { owners, suspensions } = await withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em) => ({
      owners: await suspendedBookingOwners(em),
      suspensions: await recentSuspensions(em, day),
    }),
  );
  let released = 0;
  // Booked sessions cancelled by this suspension, per membership (for the payer's notice).
  const cancelled = new Map<string, number>();
  if (owners.length) {
    const { bookingIds } = await scheduling.futureBookingsInternal({
      tenantId,
      bookingIds: [...new Set(owners.map((o) => toPublicId("sessionBooking", o.bookingId)))],
    });
    if (bookingIds.length) {
      released = await writeOp(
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
      const ahead = new Set(bookingIds);
      for (const o of owners) {
        if (!ahead.has(toPublicId("sessionBooking", o.bookingId))) continue;
        const m = toPublicId("membership", o.membershipId);
        cancelled.set(m, (cancelled.get(m) ?? 0) + 1);
      }
    }
  }
  await announceSuspensions(tenantId, suspensions, cancelled);
  return released;
}

/**
 * Tell each newly suspended membership's payer, once: the notice is an outbox event staged in a
 * write op keyed by membership + invoice, so the next day's run (which still sees the membership
 * suspended) replays instead of telling them again. A failure here never fails the release: the
 * sessions are already cancelled and the next run tries again.
 */
export async function announceSuspensions(
  tenantId: string,
  suspensions: readonly {
    membershipId: string;
    athleteId: string;
    payerUserId: string;
    invoiceId: string;
  }[],
  cancelled: ReadonlyMap<string, number>,
): Promise<void> {
  for (const s of suspensions) {
    const dedupeKey = `membership-suspended:${s.membershipId}:${s.invoiceId}`;
    try {
      await writeOp(
        systemActor(tenantId, "Dunning"),
        {
          op: "suspensionNotice",
          key: dedupeKey,
          // The count is not part of the identity: the first run's count is the notice.
          request: { membershipId: s.membershipId, invoiceId: s.invoiceId },
        },
        async (tx) => {
          await tx.emit({
            topic: "membership-suspended",
            message: {
              version: 1,
              dedupeKey,
              tenantId,
              membershipId: s.membershipId,
              athleteId: s.athleteId,
              payerUserId: s.payerUserId,
              invoiceId: s.invoiceId,
              bookingsCancelled: cancelled.get(s.membershipId) ?? 0,
              occurredAt: tx.now.toISOString(),
            },
          });
          return { announced: true };
        },
      );
    } catch (e) {
      warn("suspension notice not staged", {
        membership: s.membershipId,
        error: e instanceof Error ? e.constructor.name : "error",
      });
    }
  }
}
