import { entitlementExceptionKeys } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";

import { coded } from "#lib/errors";
import { tenantRoot, type Tx } from "../../commerce/services/op.service";
import { livePaygOrder, raisePaygInvoice } from "./payg.function";

/*
 * Owner decision D6 (2026-11-14): a pay-as-you-go session used or forfeited while the academy's
 * billing was paused is NOT billed by itself. It becomes ONE row in the exceptions queue (kind
 * `payg_held`, key `payg_held:<booking>`), and staff invoice it or waive it (with a reason,
 * audited) once billing resumes (`exceptions.ts`). A correction that releases the session closes
 * the row (`withdrawn`); one that makes it chargeable again while still paused reopens it. A waived
 * session is never charged afterwards, whatever the corrections.
 *
 * Every chargeable PAYG outcome goes through `ensurePaygCharge`: a live charge already exists →
 * nothing; billing on → the invoice; billing paused → the held row. So the same booking is charged
 * once, or held once — never both, never twice.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface ChargeableFunding {
  bookingId: string;
  sessionId: string;
  athleteId: string;
  payerUserId: string;
  amountMinor: number | null;
  currency: string | null;
  sessionScopePath: string | null;
}

type Mark = "present" | "late" | "absent" | "excused";

/** Staff waived this booking's held charge: it is never billed. */
async function heldWaived(tx: Pick<Tx, "em">, bookingUuid: string): Promise<boolean> {
  const rows = await tx.em.execute<{ n: number }[]>(
    `SELECT 1 AS n FROM entitlement_exceptions
      WHERE tenant_id = ${T} AND exception_key = ? AND status = 'resolved' AND resolution = 'waive'`,
    [entitlementExceptionKeys.paygHeld(bookingUuid)],
  );
  return rows.length > 0;
}

/** The held row for a booking: insert once; a repeat counts an occurrence; a withdrawn (or
 * invoiced-then-given-back) one opens again. Never touches a waived one. Returns true when new. */
export async function holdPaygCharge(
  tx: Tx,
  f: ChargeableFunding,
  mark: Mark | null,
): Promise<boolean> {
  const key = entitlementExceptionKeys.paygHeld(f.bookingId);
  const now = tx.now.toISOString();
  const rows = await tx.em.execute<{ id: string; fresh: boolean }[]>(
    `INSERT INTO entitlement_exceptions (id, tenant_id, exception_key, kind, athlete_id, session_id,
       booking_id, kept_status, units, amount_minor, currency, first_seen_at, last_seen_at)
     VALUES (?, ${T}, ?, 'payg_held', ?, ?, ?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, exception_key) DO UPDATE
       SET occurrences = entitlement_exceptions.occurrences + 1,
           last_seen_at = EXCLUDED.last_seen_at,
           kept_status = COALESCE(EXCLUDED.kept_status, entitlement_exceptions.kept_status),
           status = 'open', resolution = NULL, resolved_by = NULL, resolved_at = NULL,
           resolution_reason = NULL
       WHERE entitlement_exceptions.resolution IS DISTINCT FROM 'waive'
     RETURNING id::text AS id, (xmax = 0) AS fresh`,
    [
      fromPublicId("entitlementException", newPublicId("entitlementException")),
      key,
      f.athleteId,
      f.sessionId,
      f.bookingId,
      mark,
      f.amountMinor,
      f.currency,
      now,
      now,
    ],
  );
  const row = rows[0];
  if (row?.fresh)
    await tx.audit({
      action: "entitlement_exception.raised",
      scopePath: await tenantRoot(tx),
      target: {
        type: "entitlement_exception",
        id: toPublicId("entitlementException", row.id),
        athleteId: toPublicId("athlete", f.athleteId),
        eventId: toPublicId("event", f.sessionId),
      },
      changes: [
        { field: "kind", after: "payg_held", class: "public" },
        { field: "amountMinor", after: f.amountMinor, class: "public" },
      ],
      dedupeKey: `entitlement_exception.raised:${key}`,
    });
  return row?.fresh ?? false;
}

/** A correction released the session: an open held row has nothing left to bill. */
export async function withdrawHeldPayg(tx: Tx, bookingUuid: string): Promise<boolean> {
  const rows = await tx.em.execute<{ id: string; athlete_id: string; session_id: string }[]>(
    `UPDATE entitlement_exceptions
        SET status = 'resolved', resolution = 'withdrawn', resolved_at = ?,
            resolution_reason = 'The session was corrected; nothing is owed'
      WHERE tenant_id = ${T} AND exception_key = ? AND status = 'open'
      RETURNING id::text AS id, athlete_id::text AS athlete_id, session_id::text AS session_id`,
    [tx.now.toISOString(), entitlementExceptionKeys.paygHeld(bookingUuid)],
  );
  const r = rows[0];
  if (!r) return false;
  await tx.audit({
    action: "entitlement_exception.resolved",
    scopePath: await tenantRoot(tx),
    target: {
      type: "entitlement_exception",
      id: toPublicId("entitlementException", r.id),
      athleteId: toPublicId("athlete", r.athlete_id),
      eventId: toPublicId("event", r.session_id),
    },
    changes: [{ field: "resolution", after: "withdrawn", class: "public" }],
    reason: "attendance corrected",
    dedupeKey: `entitlement_exception.withdrawn:${r.id}:${tx.key}`,
  });
  return true;
}

/**
 * A PAYG session is owed (used, or forfeited by the locked policy). Charge it once: a live charge
 * already covers it → nothing; staff waived it while held → nothing; billing on → the invoice;
 * billing paused at the act → the held row for staff.
 */
export async function ensurePaygCharge(
  tx: Tx,
  f: ChargeableFunding,
  gate: { billing: boolean },
  mark: Mark | null,
): Promise<"charged" | "waived" | "invoiced" | "held" | "free"> {
  if (f.amountMinor === null || f.amountMinor <= 0 || !f.currency) return "free";
  if (await livePaygOrder(tx, f.bookingId)) return "charged";
  if (await heldWaived(tx, f.bookingId)) return "waived";
  if (!gate.billing) {
    await holdPaygCharge(tx, f, mark);
    return "held";
  }
  await raisePaygInvoice(tx, f);
  return "invoiced";
}

/** Staff chose Invoice on a held row: bill the funding now (once). */
export async function invoiceHeldPayg(tx: Tx, bookingUuid: string): Promise<void> {
  const [f] = await tx.em.execute<
    {
      status: string;
      athlete_id: string;
      payer_user_id: string;
      amount_minor: string | null;
      currency: string | null;
      session_scope_path: string | null;
    }[]
  >(
    `SELECT status, athlete_id::text AS athlete_id, payer_user_id::text AS payer_user_id,
            amount_minor::text AS amount_minor, currency,
            session_scope_path::text AS session_scope_path
       FROM booking_fundings WHERE tenant_id = ${T} AND booking_id = ? FOR UPDATE`,
    [bookingUuid],
  );
  if (!f || (f.status !== "consumed" && f.status !== "forfeited"))
    throw coded.failedPrecondition(
      "commerce_held_session_no_longer_chargeable",
      "This session is no longer chargeable (its attendance was corrected): waive it instead",
    );
  await raisePaygInvoice(tx, {
    bookingId: bookingUuid,
    athleteId: f.athlete_id,
    payerUserId: f.payer_user_id,
    amountMinor: f.amount_minor === null ? null : Number(f.amount_minor),
    currency: f.currency,
    sessionScopePath: f.session_scope_path,
  });
}

/**
 * S2 / review fix 1: ONE `payment_pending` exception per booking whose payment hold ended with a
 * register mark still waiting on it (the mark stays on the funding: `pending_mark`). A payment that
 * still arrives closes it (`payg-confirm.ts`).
 */
export async function raisePaymentPending(
  tx: Tx,
  f: {
    bookingId: string;
    athleteId: string;
    sessionId: string;
    amountMinor: number | null;
    currency: string | null;
  },
  mark: string | null,
): Promise<boolean> {
  const key = entitlementExceptionKeys.paymentPending(f.bookingId);
  const now = tx.now.toISOString();
  const rows = await tx.em.execute<{ id: string; fresh: boolean }[]>(
    `INSERT INTO entitlement_exceptions (id, tenant_id, exception_key, kind, athlete_id, session_id,
       booking_id, kept_status, amount_minor, currency, first_seen_at, last_seen_at)
     VALUES (?, ${T}, ?, 'payment_pending', ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, exception_key) DO UPDATE
       SET occurrences = entitlement_exceptions.occurrences + 1,
           last_seen_at = EXCLUDED.last_seen_at,
           kept_status = COALESCE(EXCLUDED.kept_status, entitlement_exceptions.kept_status)
     RETURNING id::text AS id, (xmax = 0) AS fresh`,
    [
      fromPublicId("entitlementException", newPublicId("entitlementException")),
      key,
      f.athleteId,
      f.sessionId,
      f.bookingId,
      mark && ["present", "late", "absent", "excused"].includes(mark) ? mark : null,
      f.amountMinor,
      f.currency,
      now,
      now,
    ],
  );
  const row = rows[0];
  if (row?.fresh)
    await tx.audit({
      action: "entitlement_exception.raised",
      scopePath: await tenantRoot(tx),
      target: {
        type: "entitlement_exception",
        id: toPublicId("entitlementException", row.id),
        athleteId: toPublicId("athlete", f.athleteId),
        eventId: toPublicId("event", f.sessionId),
      },
      changes: [{ field: "kind", after: "payment_pending", class: "public" }],
      dedupeKey: `entitlement_exception.raised:${key}`,
    });
  return row?.fresh ?? false;
}
