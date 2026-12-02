import {
  EXTRA_DECISIONS,
  EXTRA_OPEN_STATUSES,
  EXTRA_STATUSES,
  authorizationGap,
  checkAuthorizationInput,
  entitlementKeys,
  extraDecisionBlocker,
  askParentForExtra,
  extraTreatment,
  parentApprovalBlocker,
  timezoneForCountry,
  type ExtraAuthorization,
  type ExtraDecision,
  type ExtraFlag,
  type ExtraStatus,
  type ExtrasMode,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { people } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { resolveIssuer } from "../../commerce/services/issuer.service";
import { loadNames } from "../../commerce/services/names.service";
import {
  actorUserId,
  tenantRoot,
  userActor,
  writeOp,
  type Tx,
} from "../../commerce/services/op.service";
import { createOrder } from "../../commerce/functions/orders.function";
import { loadSettings } from "../../settings/functions/settings.function";
import { bookingPolicySettings } from "../../settings/listeners/settings-read.listener";
import { holds, me, read, staff } from "../../commerce/services/shared.service";
import {
  liveChargeOrder,
  nextChargeRef,
  voidExternalOrder,
} from "../../commerce/actions/external-orders.action";
import { sessionPaygRate } from "./funding.action";
import { stageNotice } from "../functions/notices.function";
import { policyInEffect } from "../services/units.service";
import { gate as moduleGate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.16 — extra sessions. An attendance mark of present / late that no reservation,
 * allowance or credit lot covered (`consume_direct` in `attendanceOutcome`) becomes ONE row in
 * `extra_sessions`, keyed `extra:<athlete>:<event>` (AC-03: at most one charge each). What happens
 * next follows the academy's `extras.mode` and the payer's recorded authorizations
 * (`extraTreatment`): invoiced at once, waiting for the parent's authorization, or waiting for
 * staff review. Nothing is charged without an authorization on record (AC-02).
 *
 *   GET  /commerce/admin/extras                        the queue + history (entitlements.view)
 *   POST /commerce/admin/extras/:id/decide             approve → invoice, waive, void (extras.decide)
 *   POST /commerce/admin/extras/decide                 the same for several rows (extras.decide)
 *   GET  /commerce/extras/authorizations               a family's own, or staff's (athleteId)
 *   POST /commerce/extras/authorizations               a payer agrees (or desk staff records it)
 *   PUT  /commerce/extras/authorizations/:id/revoke    withdraw it; past charges stay authorized
 *
 * The extra's invoice is an ordinary one (an order `externalRef` = the extra's key), priced at the
 * academy's most specific pay-as-you-go rate for the programme; with no rate the extra waits with
 * the flag `no_price` and staff enter the amount when they approve. Ids and amounts only — no
 * names are stored; the staff reason is mirrored to the audit log and never shown to the family.
 *
 * An unreserved mark first draws on units the athlete still has (`applyDirectDraw` in
 * `consumption.ts`); only a mark no unit covers reaches this file. A mark corrected after its
 * extra was invoiced and paid leaves the extra flagged `corrected` for a refund by hand.
 *
 * Billing day 1 (owner decisions 2026-11-14): a mark corrected away voids the extra's unpaid
 * invoice, and one corrected back raises a NEW invoice (`<extra key>:r<n>`) — one live charge,
 * never an extra shown `invoiced` against a void invoice (R1). An extra that would be invoiced while
 * the academy's billing was paused at the mark waits in `pending_review` flagged `academy_paused`
 * (D6). A parent approves an extra only before its session starts; after the start their answer is
 * refused and the extra goes to staff review (D7).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

// --- recording an extra (from attendance) ------------------------------------------------------

interface ExtraRow {
  id: string;
  extra_key: string;
  athlete_id: string;
  session_id: string;
  attended_on: string;
  payer_user_id: string | null;
  status: ExtraStatus;
  flag: ExtraFlag | null;
  mode: ExtrasMode;
  authorization_id: string | null;
  amount_minor: string | null;
  currency: string | null;
  order_id: string | null;
  invoice_id: string | null;
  decided_by: string | null;
  decided_at: string | Date | null;
  decision_reason: string | null;
  created_at: string | Date;
  session_starts_at: string | Date | null;
}

const SELECT_EXTRA = `SELECT id::text AS id, extra_key, athlete_id::text AS athlete_id,
       session_id::text AS session_id, attended_on::text AS attended_on,
       payer_user_id::text AS payer_user_id, status, flag, mode,
       authorization_id::text AS authorization_id, amount_minor::text AS amount_minor, currency,
       order_id::text AS order_id, invoice_id::text AS invoice_id, decided_by::text AS decided_by,
       decided_at, decision_reason, created_at, session_starts_at
  FROM extra_sessions WHERE tenant_id = ${T}`;

/**
 * After an extra's status was written: front desk's inbox follows `extra-session-changed` (E.28),
 * and the payer hears about an authorization to give or an invoice raised (E.29). Both keyed on
 * the extra and its status, so a replay or a second path announces once.
 */
async function announceExtra(tx: Tx, uuid: string): Promise<void> {
  const [r] = await tx.em.execute<ExtraRow[]>(`${SELECT_EXTRA} AND id = ?`, [uuid]);
  if (!r) return;
  const extraId = toPublicId("extraSession", r.id);
  const amount =
    r.amount_minor !== null && r.currency
      ? { amountMinor: Number(r.amount_minor), currency: r.currency }
      : null;
  await tx.emit({
    topic: "extra-session-changed",
    message: {
      version: 1,
      dedupeKey: `extra-session:${r.id}:${r.status}:${r.flag ?? "-"}`,
      tenantId: tx.tenantID,
      extraId,
      athleteId: toPublicId("athlete", r.athlete_id),
      sessionId: toPublicId("event", r.session_id),
      attendedOn: r.attended_on,
      status: r.status,
      flag: r.flag,
      amount,
      occurredAt: tx.now.toISOString(),
    },
  });
  if (!r.payer_user_id) return;
  const sessionId = toPublicId("event", r.session_id);
  if (r.status === "pending_authorization")
    await stageNotice(tx, r.payer_user_id, r.athlete_id, {
      kind: "extra_approval",
      dedupeKey: `extra_approval:${r.id}`,
      extraId,
      sessionId,
      amountMinor: amount?.amountMinor ?? null,
      currency: amount?.currency ?? null,
    });
  else if (r.status === "invoiced" && amount)
    await stageNotice(tx, r.payer_user_id, r.athlete_id, {
      kind: "extra_receipt",
      dedupeKey: `extra_receipt:${r.id}`,
      extraId,
      sessionId,
      invoiceId: r.invoice_id ? toPublicId("invoice", r.invoice_id) : null,
      amountMinor: amount.amountMinor,
      currency: amount.currency,
    });
}

/** The payer of the athlete's membership (live first), else of their latest lot; null = unknown. */
export async function payerOfAthlete(
  tx: Pick<Tx, "em">,
  athleteUuid: string,
): Promise<string | null> {
  const m = await tx.em.execute<{ p: string }[]>(
    `SELECT payer_user_id::text AS p FROM memberships
      WHERE tenant_id = ${T} AND athlete_id = ?
      ORDER BY (status IN ('active', 'past_due')) DESC, created_at DESC LIMIT 1`,
    [athleteUuid],
  );
  if (m[0]) return m[0].p;
  const g = await tx.em.execute<{ p: string }[]>(
    `SELECT payer_user_id::text AS p FROM entitlement_grants
      WHERE tenant_id = ${T} AND athlete_id = ? ORDER BY granted_at DESC LIMIT 1`,
    [athleteUuid],
  );
  return g[0]?.p ?? null;
}

/** The payer's live authorizations for the athlete, with this month's use of each. */
async function authorizationsOf(
  tx: Pick<Tx, "em">,
  athleteUuid: string,
  payerUuid: string,
  month: string,
): Promise<ExtraAuthorization[]> {
  const rows = await tx.em.execute<
    {
      id: string;
      scope: "session" | "standing";
      event_id: string | null;
      max_per_month: number | null;
      cap_minor: string | null;
      revoked_at: string | Date | null;
      used_count: string;
      used_minor: string;
    }[]
  >(
    `SELECT a.id::text AS id, a.scope, a.event_id::text AS event_id, a.max_per_month,
            a.cap_minor::text AS cap_minor, a.revoked_at,
            (SELECT COUNT(*) FROM extra_sessions x
              WHERE x.tenant_id = a.tenant_id AND x.authorization_id = a.id
                AND x.status IN ('invoiced', 'charged')
                AND to_char(x.attended_on, 'YYYY-MM') = ?)::text AS used_count,
            COALESCE((SELECT SUM(x.amount_minor) FROM extra_sessions x
              WHERE x.tenant_id = a.tenant_id AND x.authorization_id = a.id
                AND x.status IN ('invoiced', 'charged')
                AND to_char(x.attended_on, 'YYYY-MM') = ?), 0)::text AS used_minor
       FROM extra_authorizations a
      WHERE a.tenant_id = ${T} AND a.athlete_id = ? AND a.payer_user_id = ? AND a.revoked_at IS NULL
      ORDER BY a.authorized_at`,
    [month, month, athleteUuid, payerUuid],
  );
  return rows.map((r) => ({
    id: r.id,
    scope: r.scope,
    eventId: r.event_id,
    maxPerMonth: r.max_per_month,
    capMinor: r.cap_minor === null ? null : Number(r.cap_minor),
    revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
    usedCount: Number(r.used_count),
    usedMinor: Number(r.used_minor),
  }));
}

/** The pay-as-you-go price an extra of this programme costs, or null with no rate. */
async function extraPrice(
  tx: Pick<Tx, "em">,
  scopePath: string,
  date: string,
): Promise<{ amountMinor: number; currency: string } | null> {
  try {
    const r = await sessionPaygRate(tx.em, {
      kind: "",
      scopePath,
      resourceIds: [],
      coachIds: [],
      date,
      athleteDob: null,
    });
    return r ? { amountMinor: r.amountMinor, currency: r.currency } : null;
  } catch (e) {
    warn("extra price unavailable", { error: e instanceof Error ? e.message : "unknown" });
    return null;
  }
}

/**
 * One order + invoice for an extra (`externalRef` = its key, or `<key>:r<n>` once an earlier charge
 * was voided by a correction); the invoice is the charge. The live one is answered when it exists.
 */
async function invoiceExtra(
  tx: Tx,
  x: { key: string; athleteUuid: string; payerUuid: string; amountMinor: number; currency: string },
  scopePath: string | null,
): Promise<{ orderId: string; invoiceId: string | null }> {
  const found = await liveChargeOrder(tx, x.key);
  if (found) return { orderId: found.id, invoiceId: found.invoiceId ?? null };
  const ref = await nextChargeRef(tx, x.key);
  const s = await loadSettings(tx.em);
  const issuer = await resolveIssuer(
    tx.actor,
    { path: scopePath ?? (await tenantRoot(tx)) },
    x.currency,
  );
  const o = await createOrder(
    tx,
    {
      payerUserId: toPublicId("user", x.payerUuid),
      scopeId: issuer.scopeId,
      lines: [
        {
          kind: "event",
          description: "Extra session",
          unitMinor: x.amountMinor,
          quantity: 1,
          athleteId: toPublicId("athlete", x.athleteUuid),
        },
      ],
      submit: true,
      note: x.key,
      externalRef: ref,
    },
    issuer,
    s,
  );
  return { orderId: o.id, invoiceId: o.invoiceId ?? null };
}

/** Void the extra's live charge when nothing was paid on it; false when a paid one stands. */
async function voidExtraCharge(tx: Tx, key: string, reason: string): Promise<boolean> {
  const live = await liveChargeOrder(tx, key);
  if (!live?.externalRef) return true;
  return voidExternalOrder(tx, live.externalRef, reason);
}

export interface ExtraMark {
  attendanceEventId: string;
  /** evt_… */
  eventId: string;
  /** ath_… */
  athleteId: string;
  scopePath: string;
  status: string;
  occurredAt: string;
  /** The session's start, when attendance sent it (D7). */
  sessionStartsAt?: string;
}

const CHARGEABLE = new Set(["present", "late"]);

/** The extras mode in effect for the session's programme (its own policy, else the academy's). */
async function currentMode(tx: Tx, scopePath: string): Promise<ExtrasMode> {
  const p =
    (await policyInEffect(tx.em, tx.today, scopePath))?.policy ??
    (await bookingPolicySettings(tx.tenantID));
  return p.extrasMode;
}

/**
 * Attendance with no booking behind it: make (or keep) the extra for a chargeable mark, or take
 * it back when a correction made the mark non-chargeable. Idempotent on the extra's key.
 * Returns the extra's status after, or null when there is none.
 */
export async function applyExtraMark(
  tx: Tx,
  m: ExtraMark,
  gate: { billing: boolean } = { billing: true },
): Promise<ExtraStatus | null> {
  const athlete = tryFromPublicId("athlete", m.athleteId);
  const session = tryFromPublicId("event", m.eventId);
  if (!athlete || !session) return null;
  const key = entitlementKeys.extra(athlete, session);
  const [row] = await tx.em.execute<ExtraRow[]>(`${SELECT_EXTRA} AND extra_key = ? FOR UPDATE`, [
    key,
  ]);
  const chargeable = CHARGEABLE.has(m.status);

  if (row) {
    if (chargeable) {
      // S5: only a correction's void (no staff decision on it) is re-treated; a staff Void stays.
      if (row.status !== "voided" || row.decided_by !== null) return row.status;
    } else return retractExtra(tx, row);
  } else if (!chargeable) return null;

  const attendedOn = m.occurredAt.slice(0, 10);
  const payer = await payerOfAthlete(tx, athlete);
  const price = await extraPrice(tx, m.scopePath, attendedOn);
  const mode = await currentMode(tx, m.scopePath);
  const authorizations = payer
    ? await authorizationsOf(tx, athlete, payer, attendedOn.slice(0, 7))
    : [];
  const treated = extraTreatment({
    mode,
    payerKnown: payer !== null,
    amountMinor: price?.amountMinor ?? null,
    eventId: session,
    authorizations,
  });
  // A paused academy (read-only, unpaid past the threshold, suspended) raises no new invoice: an
  // extra that would be invoiced at once waits for staff review instead, flagged so staff see why
  // (`consumption.ts`, D6).
  const startsAt =
    m.sessionStartsAt && !Number.isNaN(Date.parse(m.sessionStartsAt))
      ? new Date(m.sessionStartsAt).toISOString()
      : null;
  // D7 (S7): made at or after its session's start, an extra can't be approved by the parent any
  // more — it goes straight to staff review and the parent is never asked.
  const asked =
    treated.status === "pending_authorization" &&
    !askParentForExtra({ sessionStartsAt: startsAt, now: tx.now.toISOString() })
      ? { ...treated, status: "pending_review" as const }
      : treated;
  const t =
    !gate.billing && asked.status === "invoiced"
      ? { ...asked, status: "pending_review" as const, flag: "academy_paused" as const }
      : asked;
  const id = row?.id ?? fromPublicId("extraSession", newPublicId("extraSession"));
  const now = tx.now.toISOString();
  if (row)
    await tx.em.execute(
      `UPDATE extra_sessions SET status = ?, flag = ?, mode = ?, authorization_id = ?,
              amount_minor = ?, currency = ?, payer_user_id = ?, attendance_event_id = ?,
              decided_by = NULL, decided_at = NULL, decision_reason = NULL,
              order_id = NULL, invoice_id = NULL,
              session_starts_at = COALESCE(?::timestamptz, session_starts_at), updated_at = ?
        WHERE tenant_id = ${T} AND id = ?`,
      [
        t.status,
        t.flag,
        mode,
        t.authorizationId,
        price?.amountMinor ?? null,
        price?.currency ?? null,
        payer,
        m.attendanceEventId,
        startsAt,
        now,
        id,
      ],
    );
  else
    await tx.em.execute(
      `INSERT INTO extra_sessions (id, tenant_id, extra_key, athlete_id, session_id,
         attendance_event_id, attended_on, payer_user_id, status, flag, mode, authorization_id,
         amount_minor, currency, session_starts_at, created_at, updated_at)
       VALUES (?, ${T}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        key,
        athlete,
        session,
        m.attendanceEventId,
        attendedOn,
        payer,
        t.status,
        t.flag,
        mode,
        t.authorizationId,
        price?.amountMinor ?? null,
        price?.currency ?? null,
        startsAt,
        now,
        now,
      ],
    );
  let status = t.status;
  if (t.status === "invoiced" && payer && price) {
    const o = await invoiceExtra(
      tx,
      { key, athleteUuid: athlete, payerUuid: payer, ...price },
      m.scopePath,
    );
    await tx.em.execute(
      `UPDATE extra_sessions SET order_id = ?, invoice_id = ?, updated_at = ?
        WHERE tenant_id = ${T} AND id = ?`,
      [
        fromPublicId("order", o.orderId),
        o.invoiceId ? fromPublicId("invoice", o.invoiceId) : null,
        now,
        id,
      ],
    );
    status = "invoiced";
  }
  await announceExtra(tx, id);
  await tx.audit({
    action: "extra_session.created",
    scopePath: m.scopePath,
    target: {
      type: "extra_session",
      id: toPublicId("extraSession", id),
      athleteId: m.athleteId,
      eventId: m.eventId,
    },
    changes: [
      { field: "status", after: status, class: "public" },
      { field: "mode", after: mode, class: "public" },
    ],
    dedupeKey: `extra_session.created:${key}:${m.attendanceEventId}`,
  });
  return status;
}

/** A correction made the mark non-chargeable: take the extra back as far as money allows. */
async function retractExtra(tx: Tx, row: ExtraRow): Promise<ExtraStatus> {
  const now = tx.now.toISOString();
  if (row.status === "voided" || row.status === "waived") return row.status;
  if (row.status === "invoiced" || row.status === "charged") {
    const voided = await voidExtraCharge(tx, row.extra_key, "attendance corrected");
    if (!voided) {
      await tx.em.execute(
        `UPDATE extra_sessions SET flag = 'corrected', updated_at = ? WHERE tenant_id = ${T} AND id = ?`,
        [now, row.id],
      );
      await announceExtra(tx, row.id);
      return row.status;
    }
  }
  await tx.em.execute(
    `UPDATE extra_sessions SET status = 'voided', updated_at = ? WHERE tenant_id = ${T} AND id = ?`,
    [now, row.id],
  );
  await announceExtra(tx, row.id);
  await tx.audit({
    action: "extra_session.voided",
    scopePath: await tenantRoot(tx),
    target: { type: "extra_session", id: toPublicId("extraSession", row.id) },
    changes: [{ field: "status", before: row.status, after: "voided", class: "public" }],
    reason: "attendance corrected",
    dedupeKey: `extra_session.voided:${row.id}:${tx.key}`,
  });
  return "voided";
}

// --- the queue (staff) ---------------------------------------------------------------------------

export interface ExtraWire {
  id: string;
  athleteId: string;
  athleteName: string;
  sessionId: string;
  attendedOn: string;
  payerUserId: string | null;
  payerName: string | null;
  status: ExtraStatus;
  flag: ExtraFlag | null;
  mode: ExtrasMode;
  authorizationId: string | null;
  amount: { amountMinor: number; currency: string } | null;
  invoiceId: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  createdAt: string;
}

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

const pub = (kind: Parameters<typeof toPublicId>[0], v: string | null) =>
  v === null ? null : toPublicId(kind, v);

export interface ListExtrasRequest {
  status?: string;
  athleteId?: string;
  limit?: number;
}

/** `GET /commerce/admin/extras?status=&athleteId=` — entitlements.view; newest first, 200 at most. */
export const listExtras = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/extras" },
  async (
    req: ListExtrasRequest,
  ): Promise<{
    extras: ExtraWire[];
    open: number;
    canDecide: boolean;
  }> =>
    guard(async () => {
      const a = me();
      await moduleGate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.view");
      const statuses = req.status ? req.status.split(",") : null;
      for (const s of statuses ?? [])
        if (!EXTRA_STATUSES.includes(s as ExtraStatus))
          throw coded.invalidArgument(
            "commerce_status_one_of",
            `status: one of ${EXTRA_STATUSES.join(", ")}`,
          );
      const athlete = req.athleteId ? fromPublicId("athlete", req.athleteId) : null;
      const limit = Math.min(Math.max(req.limit ?? 100, 1), 200);
      const got = await read(a, async (em) => ({
        rows: await em.execute<ExtraRow[]>(
          `${SELECT_EXTRA}
             AND (?::text[] IS NULL OR status = ANY(?::text[]))
             AND (?::uuid IS NULL OR athlete_id = ?::uuid)
           ORDER BY created_at DESC, id LIMIT ?`,
          [
            statuses ? `{${statuses.join(",")}}` : null,
            statuses ? `{${statuses.join(",")}}` : null,
            athlete,
            athlete,
            limit,
          ],
        ),
        open: Number(
          (
            await em.execute<{ n: string }[]>(
              `SELECT COUNT(*)::text AS n FROM extra_sessions
                WHERE tenant_id = ${T} AND status IN ('pending_authorization', 'pending_review')`,
            )
          )[0]?.n ?? 0,
        ),
      }));
      const names = await loadNames(
        got.rows.map((r) => toPublicId("athlete", r.athlete_id)),
        got.rows.flatMap((r) => (r.payer_user_id ? [toPublicId("user", r.payer_user_id)] : [])),
      );
      return {
        open: got.open,
        // The rule the decide routes check (`extras.decide`, tenant-wide), told to the console.
        // A support session is refused on the financial-tagged decide routes: never offered there.
        canDecide: !a.actingFor && holds(a, "extras.decide"),
        extras: got.rows.map((r) => {
          const payerId = pub("user", r.payer_user_id);
          const athleteId = toPublicId("athlete", r.athlete_id);
          return {
            id: toPublicId("extraSession", r.id),
            athleteId,
            athleteName: names.athleteName(athleteId),
            sessionId: toPublicId("event", r.session_id),
            attendedOn: r.attended_on,
            payerUserId: payerId,
            payerName: payerId ? names.payer(payerId).name : null,
            status: r.status,
            flag: r.flag,
            mode: r.mode,
            authorizationId: pub("extraAuthorization", r.authorization_id),
            amount:
              r.amount_minor !== null && r.currency
                ? { amountMinor: Number(r.amount_minor), currency: r.currency }
                : null,
            invoiceId: pub("invoice", r.invoice_id),
            decidedAt: iso(r.decided_at),
            decisionReason: r.decision_reason,
            createdAt: iso(r.created_at)!,
          };
        }),
      };
    }),
);

// --- deciding ------------------------------------------------------------------------------------

export interface DecideExtraRequest extends Idem {
  id: string;
  decision: ExtraDecision;
  /** Mandatory for waive and void (at least 5 characters): it goes to the audit log. */
  reason?: string;
  /** Approve only: the price when the extra has none (before VAT, minor units). */
  amountMinor?: number;
}

export interface DecideExtrasRequest extends Idem {
  ids: string[];
  decision: ExtraDecision;
  reason?: string;
}

const MAX_BATCH = 50;

/** Apply one decision to one extra inside a write transaction; returns its status after. */
export async function decideExtra(
  tx: Tx,
  id: string,
  decision: ExtraDecision,
  reason: string | undefined,
  amountMinor: number | undefined,
): Promise<ExtraStatus> {
  const uuid = fromPublicId("extraSession", id);
  const [row] = await tx.em.execute<ExtraRow[]>(`${SELECT_EXTRA} AND id = ? FOR UPDATE`, [uuid]);
  if (!row) throw coded.notFound("commerce_extra_session_not_found", "extra session not found");
  const blocker = extraDecisionBlocker(row.status, decision);
  if (blocker) throw coded.failedPrecondition("commerce_extras_failed_precondition", blocker);
  if (decision !== "approve" && (reason?.trim().length ?? 0) < 5)
    throw coded.invalidArgument(
      "commerce_give_reason_at_least_5_characters_it",
      "Give a reason (at least 5 characters) — it goes in the audit log",
    );
  const by = actorUserId(tx.actor);
  if (!by)
    throw coded.failedPrecondition(
      "commerce_decision_needs_signed_in_user",
      "a decision needs a signed-in user",
    );
  const now = tx.now.toISOString();
  let status: ExtraStatus;
  if (decision === "approve") {
    if (!row.payer_user_id)
      throw coded.failedPrecondition(
        "commerce_no_payer_is_known_for_this_athlete",
        "No payer is known for this athlete; link a guardian first",
      );
    const price =
      row.amount_minor !== null && row.currency
        ? { amountMinor: Number(row.amount_minor), currency: row.currency }
        : amountMinor !== undefined
          ? { amountMinor, currency: (await loadSettings(tx.em)).currency }
          : null;
    if (!price)
      throw coded.invalidArgument(
        "commerce_enter_price_this_programme_has_no_pay",
        "Enter the price: this programme has no pay-as-you-go rate",
      );
    if (!Number.isSafeInteger(price.amountMinor) || price.amountMinor < 0)
      throw coded.invalidArgument(
        "commerce_price_is_whole_minor_units_zero_or",
        "The price is whole minor units, zero or more",
      );
    const o = await invoiceExtra(
      tx,
      {
        key: row.extra_key,
        athleteUuid: row.athlete_id,
        payerUuid: row.payer_user_id,
        ...price,
      },
      null,
    );
    await tx.em.execute(
      `UPDATE extra_sessions SET status = 'invoiced', amount_minor = ?, currency = ?, order_id = ?,
              invoice_id = ?, decided_by = ?, decided_at = ?, decision_reason = ?, updated_at = ?
        WHERE tenant_id = ${T} AND id = ?`,
      [
        price.amountMinor,
        price.currency,
        fromPublicId("order", o.orderId),
        o.invoiceId ? fromPublicId("invoice", o.invoiceId) : null,
        fromPublicId("user", by),
        now,
        reason?.trim() ?? null,
        now,
        uuid,
      ],
    );
    status = "invoiced";
  } else {
    if (decision === "void" && row.status === "invoiced")
      if (!(await voidExtraCharge(tx, row.extra_key, reason!.trim())))
        throw coded.failedPrecondition(
          "commerce_invoice_is_paid_refund_it_from_invoice",
          "The invoice is paid; refund it from the invoice instead",
        );
    status = decision === "waive" ? "waived" : "voided";
    await tx.em.execute(
      `UPDATE extra_sessions SET status = ?, decided_by = ?, decided_at = ?, decision_reason = ?,
              updated_at = ? WHERE tenant_id = ${T} AND id = ?`,
      [status, fromPublicId("user", by), now, reason!.trim(), now, uuid],
    );
  }
  await announceExtra(tx, uuid);
  await tx.audit({
    action: `extra_session.${decision === "approve" ? "approved" : status}`,
    scopePath: await tenantRoot(tx),
    target: {
      type: "extra_session",
      id,
      athleteId: toPublicId("athlete", row.athlete_id),
      eventId: toPublicId("event", row.session_id),
    },
    changes: [{ field: "status", before: row.status, after: status, class: "public" }],
    reason: reason?.trim() ?? null,
  });
  return status;
}

const decisionOf = (d: string): ExtraDecision => {
  if (!EXTRA_DECISIONS.includes(d as ExtraDecision))
    throw coded.invalidArgument(
      "commerce_decision_one_of",
      `decision: one of ${EXTRA_DECISIONS.join(", ")}`,
    );
  return d as ExtraDecision;
};

/** `POST /commerce/admin/extras/:id/decide` — extras.decide. */
export const decideExtraSession = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/extras/:id/decide",
    tags: ["financial"],
  },
  async (req: DecideExtraRequest): Promise<{ id: string; status: ExtraStatus }> =>
    guard(async () => {
      const a = me();
      await moduleGate.requireModule("memberships", a.tenantID);
      staff(a, "extras.decide");
      const decision = decisionOf(req.decision);
      const status = await writeOp(
        userActor(a),
        { op: "decideExtra", key: req.idempotencyKey, request: req },
        (tx) => decideExtra(tx, req.id, decision, req.reason, req.amountMinor),
      );
      return { id: req.id, status };
    }),
);

/** `POST /commerce/admin/extras/decide` — extras.decide; up to 50 rows, all or none. */
export const decideExtraSessions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/extras/decide",
    tags: ["financial"],
  },
  async (req: DecideExtrasRequest): Promise<{ results: { id: string; status: ExtraStatus }[] }> =>
    guard(async () => {
      const a = me();
      await moduleGate.requireModule("memberships", a.tenantID);
      staff(a, "extras.decide");
      const decision = decisionOf(req.decision);
      const ids = [...new Set(req.ids)];
      if (!ids.length || ids.length > MAX_BATCH)
        throw coded.invalidArgument(
          "commerce_choose_between_1_and_extras",
          `Choose between 1 and ${MAX_BATCH} extras`,
        );
      const results = await writeOp(
        userActor(a),
        { op: "decideExtras", key: req.idempotencyKey, request: req },
        async (tx) => {
          const out: { id: string; status: ExtraStatus }[] = [];
          for (const id of ids)
            out.push({ id, status: await decideExtra(tx, id, decision, req.reason, undefined) });
          return out;
        },
      );
      return { results };
    }),
);

// --- the family's own extras (E.25) -------------------------------------------------------------

export interface FamilyExtraWire {
  id: string;
  athleteId: string;
  athleteName: string;
  sessionId: string;
  attendedOn: string;
  status: ExtraStatus;
  /** The academy's pay-as-you-go price for the session (before VAT); null = staff will price it. */
  amount: { amountMinor: number; currency: string } | null;
  invoiceId: string | null;
  /** Waiting for this family's answer (pending_authorization). */
  needsAuthorization: boolean;
  createdAt: string;
}

/**
 * `GET /commerce/extras/mine` — the extra sessions the caller pays for: every open one plus the
 * last 90 days. The staff reason and flags stay with staff.
 */
export const myExtras = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/extras/mine" },
  async (): Promise<{ extras: FamilyExtraWire[] }> =>
    guard(async () => {
      const a = me();
      await moduleGate.requireModule("memberships", a.tenantID);
      const payer = fromPublicId("user", a.userID);
      const rows = await read(a, (em) =>
        em.execute<ExtraRow[]>(
          `${SELECT_EXTRA} AND payer_user_id = ?
             AND (status = ANY(?::text[]) OR created_at > now() - interval '90 days')
           ORDER BY created_at DESC, id LIMIT 100`,
          [payer, `{${EXTRA_OPEN_STATUSES.join(",")}}`],
        ),
      );
      const names = await loadNames(
        rows.map((r) => toPublicId("athlete", r.athlete_id)),
        [],
      );
      return {
        extras: rows.map((r) => {
          const athleteId = toPublicId("athlete", r.athlete_id);
          return {
            id: toPublicId("extraSession", r.id),
            athleteId,
            athleteName: names.athleteName(athleteId),
            sessionId: toPublicId("event", r.session_id),
            attendedOn: r.attended_on,
            status: r.status,
            amount:
              r.amount_minor !== null && r.currency
                ? { amountMinor: Number(r.amount_minor), currency: r.currency }
                : null,
            invoiceId: pub("invoice", r.invoice_id),
            needsAuthorization: r.status === "pending_authorization",
            createdAt: iso(r.created_at)!,
          };
        }),
      };
    }),
);

/**
 * The payer answered a pending extra with a new authorization (inside the giving write): when it
 * covers the extra, the extra is invoiced now (or waits for staff to price it). Anything else is
 * refused, so a family never records consent that silently doesn't apply.
 */
async function settleWithAuthorization(
  tx: Tx,
  extraId: string,
  authUuid: string,
  payerUuid: string,
  athleteUuid: string,
): Promise<void> {
  const uuid = fromPublicId("extraSession", extraId);
  const [row] = await tx.em.execute<ExtraRow[]>(`${SELECT_EXTRA} AND id = ? FOR UPDATE`, [uuid]);
  if (!row || row.payer_user_id !== payerUuid || row.athlete_id !== athleteUuid)
    throw coded.notFound("commerce_extra_session_not_found", "extra session not found");
  if (row.status !== "pending_authorization")
    throw coded.failedPrecondition(
      "commerce_this_extra_session_does_not_wait_for",
      "This extra session doesn't wait for an authorization",
    );
  const amountMinor = row.amount_minor === null ? null : Number(row.amount_minor);
  const mine = (
    await authorizationsOf(tx, athleteUuid, payerUuid, row.attended_on.slice(0, 7))
  ).find((x) => x.id === authUuid);
  const gap = mine ? authorizationGap(mine, { eventId: row.session_id, amountMinor }) : "missing";
  if (gap && gap !== "no_price")
    throw coded.failedPrecondition(
      "commerce_this_authorization_does_not_cover_that_session",
      "This authorization doesn't cover that session — check the session or the monthly limit",
    );
  const now = tx.now.toISOString();
  if (amountMinor === null || !row.currency) {
    await tx.em.execute(
      `UPDATE extra_sessions SET status = 'pending_review', flag = 'no_price', authorization_id = ?,
              updated_at = ? WHERE tenant_id = ${T} AND id = ?`,
      [authUuid, now, uuid],
    );
  } else {
    const o = await invoiceExtra(
      tx,
      {
        key: row.extra_key,
        athleteUuid,
        payerUuid,
        amountMinor,
        currency: row.currency,
      },
      null,
    );
    await tx.em.execute(
      `UPDATE extra_sessions SET status = 'invoiced', authorization_id = ?, order_id = ?,
              invoice_id = ?, updated_at = ? WHERE tenant_id = ${T} AND id = ?`,
      [
        authUuid,
        fromPublicId("order", o.orderId),
        o.invoiceId ? fromPublicId("invoice", o.invoiceId) : null,
        now,
        uuid,
      ],
    );
  }
  await announceExtra(tx, uuid);
  await tx.audit({
    action: "extra_session.authorized",
    scopePath: await tenantRoot(tx),
    target: {
      type: "extra_session",
      id: extraId,
      athleteId: toPublicId("athlete", athleteUuid),
      eventId: toPublicId("event", row.session_id),
    },
    changes: [
      {
        field: "status",
        before: row.status,
        after: amountMinor === null ? "pending_review" : "invoiced",
        class: "public",
      },
    ],
  });
}

// --- authorizations ------------------------------------------------------------------------------

export interface ExtraAuthorizationWire {
  id: string;
  athleteId: string;
  payerUserId: string;
  scope: "session" | "standing";
  eventId: string | null;
  maxPerMonth: number | null;
  capMinor: number | null;
  consentVersion: string;
  channel: "app" | "desk" | "web";
  authorizedAt: string;
  revokedAt: string | null;
}

interface AuthRow {
  id: string;
  athlete_id: string;
  payer_user_id: string;
  scope: "session" | "standing";
  event_id: string | null;
  max_per_month: number | null;
  cap_minor: string | null;
  consent_version: string;
  channel: "app" | "desk" | "web";
  authorized_at: string | Date;
  revoked_at: string | Date | null;
}

const SELECT_AUTH = `SELECT id::text AS id, athlete_id::text AS athlete_id,
       payer_user_id::text AS payer_user_id, scope, event_id::text AS event_id, max_per_month,
       cap_minor::text AS cap_minor, consent_version, channel, authorized_at, revoked_at
  FROM extra_authorizations WHERE tenant_id = ${T}`;

const authWire = (r: AuthRow): ExtraAuthorizationWire => ({
  id: toPublicId("extraAuthorization", r.id),
  athleteId: toPublicId("athlete", r.athlete_id),
  payerUserId: toPublicId("user", r.payer_user_id),
  scope: r.scope,
  eventId: pub("event", r.event_id),
  maxPerMonth: r.max_per_month,
  capMinor: r.cap_minor === null ? null : Number(r.cap_minor),
  consentVersion: r.consent_version,
  channel: r.channel,
  authorizedAt: iso(r.authorized_at)!,
  revokedAt: iso(r.revoked_at),
});

/** The children the caller is a guardian of (people owns the links); [] when people can't say. */
export async function ownChildIds(): Promise<string[]> {
  try {
    return (await people.relationships()).childIds;
  } catch (e) {
    warn("extras: relationships unavailable", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return [];
  }
}

export interface ListAuthorizationsRequest {
  athleteId: string;
}

/**
 * `GET /commerce/extras/authorizations?athleteId=` — a guardian of the athlete sees their own
 * agreements; staff with `entitlements.view` see every payer's. Anything else is `not_found`.
 */
export const listExtraAuthorizations = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/extras/authorizations",
  },
  async (req: ListAuthorizationsRequest): Promise<{ authorizations: ExtraAuthorizationWire[] }> =>
    guard(async () => {
      const a = me();
      await moduleGate.requireModule("memberships", a.tenantID);
      const athlete = fromPublicId("athlete", req.athleteId);
      const isStaff = holds(a, "entitlements.view");
      if (!isStaff && !(await ownChildIds()).includes(req.athleteId))
        throw coded.notFound("commerce_athlete_not_found", "athlete not found");
      const rows = await read(a, (em) =>
        em.execute<AuthRow[]>(
          `${SELECT_AUTH} AND athlete_id = ? AND (?::boolean OR payer_user_id = ?::uuid)
            ORDER BY authorized_at DESC`,
          [athlete, isStaff, fromPublicId("user", a.userID)],
        ),
      );
      return { authorizations: rows.map(authWire) };
    }),
);

export interface GiveAuthorizationRequest extends Idem {
  athleteId: string;
  scope: "session" | "standing";
  /** evt_… of the session, for `scope: session`. */
  eventId?: string | null;
  maxPerMonth?: number | null;
  capMinor?: number | null;
  /** The consent text version the payer accepted (recorded as given). */
  consentVersion: string;
  /** Staff recording an agreement at the desk name the payer (usr_…); a guardian never does. */
  payerUserId?: string | null;
  /**
   * Spec 058 E.25: the extra (exs_…) this answers — the parent agreeing from the approval
   * notice. The new authorization must cover it; the extra is then invoiced in the same write.
   */
  extraId?: string | null;
}

/**
 * The academy's time zone, from its billing entity's country (the one invoices are dated in); the
 * default zone when it can't be read. For extras made before their start time was recorded (D7).
 */
async function academyTimeZone(a: ReturnType<typeof me>): Promise<string> {
  try {
    const currency = (await read(a, (em) => loadSettings(em))).currency;
    const root = [...a.grantedPaths].sort((x, y) => x.length - y.length)[0];
    const issuer = await resolveIssuer(userActor(a), { path: root ?? "" }, currency);
    return timezoneForCountry(issuer.entity?.country);
  } catch (e) {
    warn("academy time zone unavailable", { error: e instanceof Error ? e.message : "unknown" });
    return timezoneForCountry(undefined);
  }
}

/**
 * Owner decision D7: a parent answering an extra (`extraId`) after its session started. The extra
 * goes to staff review (once, in its own write, so it stands although the answer is refused) and
 * the caller gets the refusal message; null when the answer may go ahead.
 */
async function refuseLateApproval(
  a: ReturnType<typeof me>,
  extraId: string,
  payerUuid: string,
  athleteUuid: string,
): Promise<string | null> {
  const uuid = fromPublicId("extraSession", extraId);
  const [row] = await read(a, (em) => em.execute<ExtraRow[]>(`${SELECT_EXTRA} AND id = ?`, [uuid]));
  if (!row || row.payer_user_id !== payerUuid || row.athlete_id !== athleteUuid)
    throw coded.notFound("commerce_extra_session_not_found", "extra session not found");
  const timeZone = await academyTimeZone(a);
  const blocker = parentApprovalBlocker({
    timeZone,
    sessionStartsAt: row.session_starts_at ? new Date(row.session_starts_at).toISOString() : null,
    attendedOn: row.attended_on,
    now: new Date().toISOString(),
  });
  if (!blocker) return null;
  await writeOp(
    userActor(a),
    {
      op: "extraApprovalAfterStart",
      key: `extra-approval-after-start:${uuid}`,
      request: { extraId },
    },
    async (tx) => {
      const moved = await tx.em.execute<{ id: string }[]>(
        `UPDATE extra_sessions SET status = 'pending_review', updated_at = ?
          WHERE tenant_id = ${T} AND id = ? AND status = 'pending_authorization'
          RETURNING id::text AS id`,
        [tx.now.toISOString(), uuid],
      );
      if (!moved.length) return;
      await announceExtra(tx, uuid);
      await tx.audit({
        action: "extra_session.sent_to_review",
        scopePath: await tenantRoot(tx),
        target: {
          type: "extra_session",
          id: extraId,
          athleteId: toPublicId("athlete", row.athlete_id),
          eventId: toPublicId("event", row.session_id),
        },
        changes: [
          {
            field: "status",
            before: "pending_authorization",
            after: "pending_review",
            class: "public",
          },
        ],
        reason: "parent answered after the session started",
      });
    },
  );
  return blocker;
}

/**
 * `POST /commerce/extras/authorizations` — a guardian agrees to pay for extra sessions of their
 * child (channel `app`), or desk staff with `extras.decide` records it for the family (`desk`).
 * Recorded before the attendance, never after: it only covers sessions marked later. Answering
 * an extra (`extraId`) is accepted only before its session starts (D7): after it the answer is
 * refused (`failed_precondition`) and the extra goes to staff review.
 */
export const giveExtraAuthorization = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/extras/authorizations",
  },
  async (req: GiveAuthorizationRequest): Promise<ExtraAuthorizationWire> =>
    guard(async () => {
      const a = me();
      await moduleGate.requireModule("memberships", a.tenantID);
      const athlete = fromPublicId("athlete", req.athleteId);
      const problem = checkAuthorizationInput(req);
      if (problem) throw coded.invalidArgument("commerce_extras_invalid_input", problem);
      const deskStaff = holds(a, "extras.decide");
      let payer = a.userID;
      if (req.payerUserId) {
        if (!deskStaff)
          throw coded.permissionDenied(
            "commerce_missing_permission_extras_decide",
            "missing permission extras.decide",
          );
        payer = req.payerUserId;
        fromPublicId("user", payer);
      } else if (!(await ownChildIds()).includes(req.athleteId)) {
        throw coded.notFound("commerce_athlete_not_found", "athlete not found");
      }
      const eventUuid = req.eventId ? fromPublicId("event", req.eventId) : null;
      if (req.extraId) {
        const late = await refuseLateApproval(a, req.extraId, fromPublicId("user", payer), athlete);
        if (late) throw coded.failedPrecondition("commerce_extra_session_already_started", late);
      }
      const id = await writeOp(
        userActor(a),
        { op: "giveExtraAuthorization", key: req.idempotencyKey, request: req },
        async (tx) => {
          const uuid = fromPublicId("extraAuthorization", newPublicId("extraAuthorization"));
          await tx.em.execute(
            `INSERT INTO extra_authorizations (id, tenant_id, payer_user_id, athlete_id, scope,
               event_id, max_per_month, cap_minor, consent_version, channel, authorized_by,
               authorized_at)
             VALUES (?, ${T}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              uuid,
              fromPublicId("user", payer),
              athlete,
              req.scope,
              eventUuid,
              req.maxPerMonth ?? null,
              req.capMinor ?? null,
              req.consentVersion,
              req.payerUserId ? "desk" : "app",
              fromPublicId("user", a.userID),
              tx.now.toISOString(),
            ],
          );
          if (req.extraId)
            await settleWithAuthorization(
              tx,
              req.extraId,
              uuid,
              fromPublicId("user", payer),
              athlete,
            );
          await tx.audit({
            action: "extra_authorization.given",
            scopePath: await tenantRoot(tx),
            target: {
              type: "extra_authorization",
              id: toPublicId("extraAuthorization", uuid),
              athleteId: req.athleteId,
            },
            changes: [
              { field: "scope", after: req.scope, class: "public" },
              { field: "consentVersion", after: req.consentVersion, class: "public" },
            ],
          });
          return uuid;
        },
      );
      const [row] = await read(a, (em) => em.execute<AuthRow[]>(`${SELECT_AUTH} AND id = ?`, [id]));
      if (!row) throw APIError.internal("authorization not found after saving it");
      return authWire(row);
    }),
);

export interface RevokeAuthorizationRequest extends Idem {
  id: string;
}

/**
 * `PUT /commerce/extras/authorizations/:id/revoke` — the payer withdraws (or staff with
 * `extras.decide` do for them). Extras already charged under it stay authorized.
 */
export const revokeExtraAuthorization = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/extras/authorizations/:id/revoke",
  },
  async (req: RevokeAuthorizationRequest): Promise<ExtraAuthorizationWire> =>
    guard(async () => {
      const a = me();
      await moduleGate.requireModule("memberships", a.tenantID);
      const uuid = fromPublicId("extraAuthorization", req.id);
      const deskStaff = holds(a, "extras.decide");
      const [mine] = await read(a, (em) =>
        em.execute<AuthRow[]>(`${SELECT_AUTH} AND id = ?`, [uuid]),
      );
      if (!mine || (!deskStaff && mine.payer_user_id !== fromPublicId("user", a.userID)))
        throw coded.notFound("commerce_authorization_not_found", "authorization not found");
      await writeOp(
        userActor(a),
        { op: "revokeExtraAuthorization", key: req.idempotencyKey, request: req },
        async (tx) => {
          const rows = await tx.em.execute<{ id: string }[]>(
            `UPDATE extra_authorizations SET revoked_at = ?, revoked_by = ?
              WHERE tenant_id = ${T} AND id = ? AND revoked_at IS NULL RETURNING id`,
            [tx.now.toISOString(), fromPublicId("user", a.userID), uuid],
          );
          if (!rows.length) return;
          await tx.audit({
            action: "extra_authorization.revoked",
            scopePath: await tenantRoot(tx),
            target: {
              type: "extra_authorization",
              id: req.id,
              athleteId: toPublicId("athlete", mine.athlete_id),
            },
            changes: [{ field: "revoked", after: true, class: "public" }],
          });
        },
      );
      const [row] = await read(a, (em) =>
        em.execute<AuthRow[]>(`${SELECT_AUTH} AND id = ?`, [uuid]),
      );
      return authWire(row!);
    }),
);
