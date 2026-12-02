import {
  ENTITLEMENT_EXCEPTION_KINDS,
  UNRESOLVED_AFTER_HOURS,
  entitlementExceptionKeys,
  exceptionResolutionBlocker,
  heldTotalWithVat,
  type EntitlementExceptionKind,
  type EntitlementExceptionResolution,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { error } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import {
  attendanceConflictDetected,
  type AttendanceConflictDetectedV1,
} from "../../../../../../academorix/attendance/src/infra/topics";
import { coded, guard, withCode } from "#lib/errors";
import { billingState } from "../../billing/services/billing-pause.service";
import { loadNames } from "../../commerce/services/names.service";
import {
  actorUserId,
  systemActor,
  tenantRoot,
  userActor,
  writeOp,
  type Tx,
} from "../../commerce/services/op.service";
import { getOrm } from "../../../database/orm";
import { knownTenants } from "../../commerce/actions/outbox.action";
import { resolveIssuer } from "../../commerce/services/issuer.service";
import { salesPolicyAt } from "../../tax/services/tax-policy.service";
import type { SalesPolicy } from "../../tax/functions/tax-policy-rules.function";
import { holds, me, read, staff } from "../../commerce/services/shared.service";
import { settleUnresolvedReservation } from "../listeners/consumption.listener";
import { invoiceHeldPayg } from "../functions/held.function";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.28 / E.31 — the exceptions queue beside the extras (`entitlement_exceptions`).
 *
 *   attendance-conflict-detected  → one `attendance_conflict` per athlete and session (an offline
 *                                    device lost to the register; a second device or a replay only
 *                                    counts another occurrence). The register kept one mark, so the
 *                                    units moved once (AC-09); staff keep it or correct the register.
 *   sweep (hourly)                → one `unresolved_reservation` per booking still reserved 24 h
 *                                    after its session ended with no attendance outcome. Never
 *                                    forfeited silently: staff release or forfeit it.
 *   paused billing (D6)           → one `payg_held` per pay-as-you-go booking used or forfeited
 *                                    while the academy's billing was paused (`held.ts`). Staff
 *                                    invoice it or waive it, only while billing is not paused.
 *   pack money back               → one `pack_reversed` per lot whose refund / lost dispute left
 *                                    used or booked credits it couldn't take back (`pack-reversal.ts`).
 *                                    Staff keep the result (any charge is a separate invoice).
 *
 *   GET  /commerce/admin/exceptions                 the queue (entitlements.view)
 *   POST /commerce/admin/exceptions/:id/resolve     one (entitlements.adjust; reason required)
 *   POST /commerce/admin/exceptions/resolve         up to 50, all or none
 *
 * Ids, marks and codes only. The staff reason is stored and mirrored to the audit log (AC-11).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const MAX_BATCH = 50;

type Mark = "present" | "late" | "absent" | "excused";

interface ExceptionRow {
  id: string;
  kind: EntitlementExceptionKind;
  athlete_id: string;
  session_id: string | null;
  booking_id: string | null;
  grant_id: string | null;
  invoice_id: string | null;
  units: number | null;
  amount_minor: string | null;
  currency: string | null;
  kept_status: Mark | null;
  incoming_status: Mark | null;
  occurrences: number;
  status: "open" | "resolved";
  resolution: EntitlementExceptionResolution | null;
  resolved_by: string | null;
  resolved_at: string | Date | null;
  resolution_reason: string | null;
  first_seen_at: string | Date;
  last_seen_at: string | Date;
}

const SELECT = `SELECT id::text AS id, kind, athlete_id::text AS athlete_id,
       session_id::text AS session_id, booking_id::text AS booking_id,
       grant_id::text AS grant_id, invoice_id::text AS invoice_id, units,
       amount_minor::text AS amount_minor, currency, kept_status,
       incoming_status, occurrences, status, resolution, resolved_by::text AS resolved_by,
       resolved_at, resolution_reason, first_seen_at, last_seen_at
  FROM entitlement_exceptions WHERE tenant_id = ${T}`;

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

// --- raising ---------------------------------------------------------------------------------------

/** Insert the exception once (by key); a repeat counts an occurrence. Returns true when new. */
async function raise(
  tx: Tx,
  e: {
    key: string;
    kind: EntitlementExceptionKind;
    athleteUuid: string;
    sessionUuid: string;
    bookingUuid?: string | null;
    kept?: Mark | null;
    incoming?: Mark | null;
  },
): Promise<boolean> {
  const now = tx.now.toISOString();
  const id = fromPublicId("entitlementException", newPublicId("entitlementException"));
  const rows = await tx.em.execute<{ id: string; fresh: boolean }[]>(
    `INSERT INTO entitlement_exceptions (id, tenant_id, exception_key, kind, athlete_id, session_id,
       booking_id, kept_status, incoming_status, first_seen_at, last_seen_at)
     VALUES (?, ${T}, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, exception_key) DO UPDATE
       SET occurrences = entitlement_exceptions.occurrences + 1,
           last_seen_at = EXCLUDED.last_seen_at,
           incoming_status = COALESCE(EXCLUDED.incoming_status, entitlement_exceptions.incoming_status)
     RETURNING id::text AS id, (xmax = 0) AS fresh`,
    [
      id,
      e.key,
      e.kind,
      e.athleteUuid,
      e.sessionUuid,
      e.bookingUuid ?? null,
      e.kept ?? null,
      e.incoming ?? null,
      now,
      now,
    ],
  );
  const row = rows[0]!;
  if (row.fresh)
    await tx.audit({
      action: "entitlement_exception.raised",
      scopePath: await tenantRoot(tx),
      target: {
        type: "entitlement_exception",
        id: toPublicId("entitlementException", row.id),
        athleteId: toPublicId("athlete", e.athleteUuid),
        eventId: toPublicId("event", e.sessionUuid),
      },
      changes: [{ field: "kind", after: e.kind, class: "public" }],
      dedupeKey: `entitlement_exception.raised:${e.key}`,
    });
  return row.fresh;
}

/** Handler of `commerce-attendance-conflicts` (exported for tests). */
export async function onAttendanceConflict(m: AttendanceConflictDetectedV1): Promise<void> {
  const athlete = tryFromPublicId("athlete", m.athleteId);
  const session = tryFromPublicId("event", m.eventId);
  if (!athlete || !session) return;
  await writeOp(
    systemActor(m.tenantId, "Attendance sync"),
    { op: "raiseAttendanceConflict", key: m.dedupeKey, request: m },
    (tx) =>
      raise(tx, {
        key: entitlementExceptionKeys.conflict(session, athlete),
        kind: "attendance_conflict",
        athleteUuid: athlete,
        sessionUuid: session,
        kept: m.keptStatus,
        incoming: m.incomingStatus,
      }),
  );
}

export const _attendanceConflicts = new Subscription(
  attendanceConflictDetected,
  "commerce-attendance-conflicts",
  { handler: onAttendanceConflict },
);

/** One tenant's reservations still waiting 24 h after their session ended → the queue. */
export async function sweepUnresolved(tenantId: string, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - UNRESOLVED_AFTER_HOURS * 3_600_000).toISOString();
  const due = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ booking_id: string; athlete_id: string; session_id: string }[]>(
      `SELECT f.booking_id::text AS booking_id, f.athlete_id::text AS athlete_id,
              f.session_id::text AS session_id
         FROM booking_fundings f
        WHERE f.tenant_id = ${T} AND f.status = 'reserved' AND f.attendance_revision IS NULL
          AND COALESCE(f.session_ends_at, f.session_starts_at) < ?
          AND NOT EXISTS (SELECT 1 FROM entitlement_exceptions x
                           WHERE x.tenant_id = f.tenant_id
                             AND x.exception_key = 'unresolved:' || f.booking_id::text)
        ORDER BY f.session_starts_at LIMIT 500`,
      [cutoff],
    ),
  );
  let raised = 0;
  for (const d of due)
    if (
      await writeOp(
        systemActor(tenantId, "Reservation sweep"),
        {
          op: "raiseUnresolved",
          key: entitlementExceptionKeys.unresolved(d.booking_id),
          request: d,
        },
        (tx) =>
          raise(tx, {
            key: entitlementExceptionKeys.unresolved(d.booking_id),
            kind: "unresolved_reservation",
            athleteUuid: d.athlete_id,
            sessionUuid: d.session_id,
            bookingUuid: d.booking_id,
          }),
      )
    )
      raised++;
  return raised;
}

export const sweepUnresolvedReservations = api(
  { expose: false, method: "POST", path: "/internal/commerce/exceptions/sweep" },
  async (): Promise<{ raised: number }> => {
    let raised = 0;
    for (const t of await knownTenants())
      try {
        raised += await sweepUnresolved(t);
      } catch (e) {
        error("unresolved reservation sweep failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { raised };
  },
);

// --- the queue -------------------------------------------------------------------------------------

export interface EntitlementExceptionWire {
  id: string;
  kind: EntitlementExceptionKind;
  athleteId: string;
  athleteName: string;
  /** null for `pack_reversed` (it is about a lot, not a session). */
  sessionId: string | null;
  bookingId: string | null;
  /** pack_reversed: the lot (egr_…) and the pack's invoice (inv_…). */
  grantId: string | null;
  invoiceId: string | null;
  /** pack_reversed: credits that could not be taken back; payg_held: 1. */
  units: number | null;
  /** payg_held: the session's locked price (before VAT). */
  amount: { amountMinor: number; currency: string } | null;
  /**
   * payg_held: the same price with the VAT the invoice will add (the invoicing entity's rate for the session's branch, worked out here
   * at read time and never stored); null when it cannot be worked out (no branch known or no entity). Equals `amount` when no VAT applies.
   */
  amountWithVat: { amountMinor: number; currency: string } | null;
  keptStatus: Mark | null;
  incomingStatus: Mark | null;
  occurrences: number;
  status: "open" | "resolved";
  resolution: EntitlementExceptionResolution | null;
  resolvedAt: string | null;
  resolutionReason: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface ListExceptionsRequest {
  /** open (default) | resolved | all */
  status?: string;
  kind?: string;
  athleteId?: string;
}

/**
 * The price of the held pay-as-you-go sessions in a list as the INVOICE will carry it (CN-23, N6-5): the invoice's own tax call
 * (`heldTotalWithVat`: `computeTax` with the branch's rate, the academy's price-entry and rounding policy and the currency step)
 * on the locked price. The rate and the policy are read the way the invoice reads them (`resolveIssuer`, `salesPolicyAt` at the
 * issuing branch), once per branch and currency per request. Worked out at read time, never stored, whole minor units. A row whose
 * branch is unknown, whose entity or policy cannot be read, or whose currency differs from the issuing currency is left out: the
 * screen shows the locked price only.
 */
async function vatInclusive(
  a: ReturnType<typeof me>,
  rows: readonly ExceptionRow[],
): Promise<Map<string, { amountMinor: number; currency: string }>> {
  const held = rows.filter(
    (r) => r.kind === "payg_held" && r.booking_id && r.amount_minor !== null && r.currency,
  );
  const out = new Map<string, { amountMinor: number; currency: string }>();
  if (!held.length) return out;
  const scopes = await read(a, (em) =>
    em.execute<{ booking_id: string; session_scope_path: string | null }[]>(
      `SELECT booking_id::text AS booking_id, session_scope_path::text AS session_scope_path
         FROM booking_fundings WHERE tenant_id = ${T} AND booking_id = ANY(?::uuid[])`,
      [`{${held.map((r) => r.booking_id).join(",")}}`],
    ),
  );
  const pathOf = new Map(scopes.map((x) => [x.booking_id, x.session_scope_path]));
  const known = new Map<
    string,
    { rateBps: number; policy: SalesPolicy; currency: string } | null
  >();
  for (const r of held) {
    const path = pathOf.get(r.booking_id as string) ?? null;
    if (!path) continue;
    const key = `${path}|${r.currency}`;
    if (!known.has(key)) {
      try {
        const issuer = await resolveIssuer(userActor(a), { path }, r.currency as string);
        known.set(key, {
          rateBps: issuer.regime.rateBps,
          policy: await salesPolicyAt(userActor(a), issuer.scopeId),
          currency: issuer.currency,
        });
      } catch {
        known.set(key, null);
      }
    }
    const k = known.get(key);
    if (!k || k.currency !== r.currency) continue;
    out.set(r.id, {
      amountMinor: heldTotalWithVat(Number(r.amount_minor), k.rateBps, k.policy, k.currency),
      currency: k.currency,
    });
  }
  return out;
}

/** `GET /commerce/admin/exceptions` — entitlements.view; open first, 200 at most. */
export const listEntitlementExceptions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/exceptions" },
  async (
    req: ListExceptionsRequest,
  ): Promise<{
    exceptions: EntitlementExceptionWire[];
    open: number;
    canResolve: boolean;
  }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.view");
      const status = req.status ?? "open";
      if (!["open", "resolved", "all"].includes(status))
        throw coded.invalidArgument(
          "commerce_status_open_resolved_or_all",
          "status: open, resolved or all",
        );
      if (req.kind && !ENTITLEMENT_EXCEPTION_KINDS.includes(req.kind as EntitlementExceptionKind))
        throw coded.invalidArgument(
          "commerce_kind_one_of",
          `kind: one of ${ENTITLEMENT_EXCEPTION_KINDS.join(", ")}`,
        );
      const athlete = req.athleteId ? fromPublicId("athlete", req.athleteId) : null;
      const got = await read(a, async (em) => ({
        rows: await em.execute<ExceptionRow[]>(
          `${SELECT}
             AND (?::text = 'all' OR status = ?::text)
             AND (?::text IS NULL OR kind = ?::text)
             AND (?::uuid IS NULL OR athlete_id = ?::uuid)
           ORDER BY (status = 'open') DESC, first_seen_at DESC, id LIMIT 200`,
          [status, status, req.kind ?? null, req.kind ?? null, athlete, athlete],
        ),
        open: Number(
          (
            await em.execute<{ n: string }[]>(
              `SELECT COUNT(*)::text AS n FROM entitlement_exceptions
                WHERE tenant_id = ${T} AND status = 'open'`,
            )
          )[0]?.n ?? 0,
        ),
      }));
      const names = await loadNames(
        got.rows.map((r) => toPublicId("athlete", r.athlete_id)),
        [],
      );
      const withVat = await vatInclusive(a, got.rows);
      return {
        open: got.open,
        // The rule the resolve routes check (`entitlements.adjust`, tenant-wide), told to the console.
        // A support session is refused on the financial-tagged resolve routes: never offered there.
        canResolve: !a.actingFor && holds(a, "entitlements.adjust"),
        exceptions: got.rows.map((r) => {
          const athleteId = toPublicId("athlete", r.athlete_id);
          return {
            id: toPublicId("entitlementException", r.id),
            kind: r.kind,
            athleteId,
            athleteName: names.athleteName(athleteId),
            sessionId: r.session_id ? toPublicId("event", r.session_id) : null,
            bookingId: r.booking_id ? toPublicId("sessionBooking", r.booking_id) : null,
            grantId: r.grant_id ? toPublicId("entitlementGrant", r.grant_id) : null,
            invoiceId: r.invoice_id ? toPublicId("invoice", r.invoice_id) : null,
            units: r.units,
            amount:
              r.amount_minor !== null && r.currency
                ? { amountMinor: Number(r.amount_minor), currency: r.currency }
                : null,
            keptStatus: r.kept_status,
            incomingStatus: r.incoming_status,
            occurrences: r.occurrences,
            status: r.status,
            resolution: r.resolution,
            resolvedAt: iso(r.resolved_at),
            resolutionReason: r.resolution_reason,
            firstSeenAt: iso(r.first_seen_at)!,
            lastSeenAt: iso(r.last_seen_at)!,
            amountWithVat: withVat.get(r.id) ?? null,
          };
        }),
      };
    }),
);

// --- resolving -------------------------------------------------------------------------------------

/**
 * Why staff can't Invoice a held session now (D6): billing paused, or its state unknown — this one
 * action fails CLOSED (a wrong guess would bill a paused academy's family). Null = go ahead.
 */
export function heldInvoiceRefusal(billing: boolean | null): Error | null {
  if (billing === null)
    return withCode(
      APIError.unavailable(
        "Couldn't check whether billing is paused for this academy; try again in a moment",
      ),
      "commerce_billing_state_unknown",
    );
  if (!billing)
    return coded.failedPrecondition(
      "commerce_billing_paused_invoice_later",
      "Billing is paused for this academy: invoice held sessions once it resumes",
    );
  return null;
}

/** Resolve one exception inside a write; returns its resolution. `billing`: the academy's billing
 * state read before the write (null = unknown). */
async function resolveOne(
  tx: Tx,
  id: string,
  resolution: string,
  reason: string | undefined,
  billing: boolean | null,
): Promise<EntitlementExceptionResolution> {
  const uuid = fromPublicId("entitlementException", id);
  const [row] = await tx.em.execute<ExceptionRow[]>(`${SELECT} AND id = ? FOR UPDATE`, [uuid]);
  if (!row) throw coded.notFound("commerce_exception_not_found", "exception not found");
  const blocker = exceptionResolutionBlocker(row.kind, row.status, resolution, reason);
  if (blocker) throw coded.failedPrecondition("commerce_exception_resolution_refused", blocker);
  const by = actorUserId(tx.actor);
  if (!by)
    throw coded.failedPrecondition(
      "commerce_resolving_needs_signed_in_user",
      "resolving needs a signed-in user",
    );
  const r = resolution as EntitlementExceptionResolution;
  if (
    row.kind === "unresolved_reservation" &&
    row.booking_id &&
    (r === "release" || r === "forfeit")
  )
    await settleUnresolvedReservation(tx, row.booking_id, r, { billing: billing ?? true });
  // D6: a held pay-as-you-go session is invoiced (once) only while billing is not paused.
  if (row.kind === "payg_held" && r === "invoice") {
    const refusal = heldInvoiceRefusal(billing);
    if (refusal) throw refusal;
    if (!row.booking_id)
      throw coded.failedPrecondition(
        "commerce_held_session_no_longer_chargeable",
        "This held item has no booking to invoice: waive it instead",
      );
    await invoiceHeldPayg(tx, row.booking_id);
  }
  const now = tx.now.toISOString();
  await tx.em.execute(
    `UPDATE entitlement_exceptions SET status = 'resolved', resolution = ?, resolved_by = ?,
            resolved_at = ?, resolution_reason = ?
      WHERE tenant_id = ${T} AND id = ?`,
    [r, fromPublicId("user", by), now, reason!.trim(), uuid],
  );
  await tx.audit({
    action: "entitlement_exception.resolved",
    scopePath: await tenantRoot(tx),
    target: {
      type: "entitlement_exception",
      id,
      athleteId: toPublicId("athlete", row.athlete_id),
      eventId: row.session_id ? toPublicId("event", row.session_id) : null,
    },
    changes: [
      { field: "status", before: "open", after: "resolved", class: "public" },
      { field: "resolution", after: r, class: "public" },
      { field: "kind", after: row.kind, class: "public" },
    ],
    reason: reason!.trim(),
  });
  return r;
}

export interface ResolveExceptionRequest extends Idem {
  id: string;
  /**
   * attendance_conflict: keep | corrected; unresolved_reservation: release | forfeit;
   * payg_held: invoice | waive (invoice only while billing is not paused); pack_reversed: keep.
   */
  resolution: string;
  /** At least 5 characters; it goes to the audit log. */
  reason: string;
}

/** `POST /commerce/admin/exceptions/:id/resolve` — entitlements.adjust. */
export const resolveEntitlementException = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/exceptions/:id/resolve",
    tags: ["financial"],
  },
  async (
    req: ResolveExceptionRequest,
  ): Promise<{ id: string; resolution: EntitlementExceptionResolution }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.adjust");
      const billing = await billingState(a.tenantID);
      const resolution = await writeOp(
        userActor(a),
        { op: "resolveEntitlementException", key: req.idempotencyKey, request: req },
        (tx) => resolveOne(tx, req.id, req.resolution, req.reason, billing),
      );
      return { id: req.id, resolution };
    }),
);

export interface ResolveExceptionsRequest extends Idem {
  ids: string[];
  resolution: string;
  reason: string;
}

/** `POST /commerce/admin/exceptions/resolve` — entitlements.adjust; up to 50, all or none. */
export const resolveEntitlementExceptions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/exceptions/resolve",
    tags: ["financial"],
  },
  async (
    req: ResolveExceptionsRequest,
  ): Promise<{ results: { id: string; resolution: EntitlementExceptionResolution }[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.adjust");
      const ids = [...new Set(req.ids)];
      if (!ids.length || ids.length > MAX_BATCH)
        throw coded.invalidArgument(
          "commerce_choose_between_1_and_exceptions",
          `Choose between 1 and ${MAX_BATCH} exceptions`,
        );
      const billing = await billingState(a.tenantID);
      const results = await writeOp(
        userActor(a),
        { op: "resolveEntitlementExceptions", key: req.idempotencyKey, request: req },
        async (tx) => {
          const out: { id: string; resolution: EntitlementExceptionResolution }[] = [];
          for (const id of ids)
            out.push({
              id,
              resolution: await resolveOne(tx, id, req.resolution, req.reason, billing),
            });
          return out;
        },
      );
      return { results };
    }),
);
