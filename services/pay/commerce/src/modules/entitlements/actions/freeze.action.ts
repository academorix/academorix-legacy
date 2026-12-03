import { randomUUID } from "node:crypto";

import {
  extendForFreeze,
  freezeDays,
  freezeUnits,
  parseIsoDate,
  suggestInjuryPause,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { medical, scheduling } from "~encore/clients";

import { guard, coded } from "#lib/errors";
import { MembershipRow } from "../../../database/entities/entities";
import { me, readScoped, staff, today } from "../../commerce/services/shared.service";

import {
  actorUserId,
  systemActor,
  userActor,
  writeOp,
  type Tx,
} from "../../commerce/services/op.service";
import { getOrm } from "../../../database/orm";
import { applySuspensionRelease, lockAthleteUnits } from "../listeners/consumption.listener";
import { bookingSetKey } from "../services/suspension.service";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.37 — a freeze or injury pause on a membership, applied to the athlete's units:
 *
 *   1. in the freeze's own transaction: every lot of the athlete still live at the freeze start
 *      (units available or reserved) gets its expiry moved out by the freeze days — recorded in
 *      `entitlement_extensions` (migration 27), once per lot and freeze, whatever the retries;
 *   2. after it: the athlete's live bookings on sessions inside the window are released (units
 *      back, never forfeited — the family didn't miss them) and scheduling cancels them, so the
 *      seats free up. Each step is idempotent, so a retried freeze finishes the job.
 *
 * The reason is a code (`freeze` | `injury`); an injury pause is staff's decision, suggested only
 * from the medical status word (never a diagnosis).
 *
 * Every pause is also recorded once per membership and dates (`membership_freezes`, migration 49),
 * so the freeze days a membership already used this year can be counted (ACA-671, CN-18).
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export const FREEZE_REASON = "Membership frozen for these dates";

export interface FreezeWindow {
  membershipId: string;
  athleteId: string;
  from: string;
  until: string;
  reason: "freeze" | "injury";
}

const freezeKey = (w: FreezeWindow) => `freeze:${w.membershipId}:${w.from}:${w.until}`;

/**
 * Record the pause once per membership and dates (ACA-671), in the pause's own transaction. Both
 * the family freeze and the staff pause pass through `extendLotsForFreeze`, so both are counted;
 * a replay adds nothing. The kind is a code, never a diagnosis.
 */
async function recordFreeze(tx: Tx, w: FreezeWindow): Promise<void> {
  const user = actorUserId(tx.actor);
  await tx.em.execute(
    `INSERT INTO membership_freezes (id, tenant_id, membership_id, from_on, until_on, days, kind,
       actor_user_id, at)
     VALUES (?, ${T}, ?, ?::date, ?::date, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, membership_id, from_on, until_on) DO NOTHING`,
    [
      randomUUID(),
      fromPublicId("membership", w.membershipId),
      w.from,
      w.until,
      freezeDays(w),
      w.reason,
      user ? fromPublicId("user", user) : null,
      tx.now.toISOString(),
    ],
  );
}

/**
 * The freeze days a membership already used in calendar `year` (ACA-671, CN-18): the days of its
 * recorded freezes that fall inside that year. Injury pauses are not counted: they don't use the
 * yearly freeze allowance. Runs under the caller's tenant (RLS).
 */
export async function freezeDaysUsedInYear(
  em: Pick<EntityManager, "execute">,
  membershipId: string,
  year: number,
): Promise<number> {
  const first = `${String(year).padStart(4, "0")}-01-01`;
  const last = `${String(year).padStart(4, "0")}-12-31`;
  const rows = await em.execute<{ days: number | string }[]>(
    `SELECT COALESCE(SUM(LEAST(until_on, ?::date) - GREATEST(from_on, ?::date) + 1), 0)::int AS days
       FROM membership_freezes
      WHERE tenant_id = ${T} AND membership_id = ? AND kind = 'freeze'
        AND from_on <= ?::date AND until_on >= ?::date`,
    [last, first, fromPublicId("membership", membershipId), last, first],
  );
  return Number(rows[0]?.days ?? 0);
}

/**
 * Step 1 (inside the freeze's writeOp): record the pause and extend the live lots. Answers the
 * lots extended.
 */
export async function extendLotsForFreeze(tx: Tx, w: FreezeWindow): Promise<number> {
  await recordFreeze(tx, w);
  const athlete = fromPublicId("athlete", w.athleteId);
  await lockAthleteUnits(tx, athlete);
  const lots = await tx.em.execute<{ id: string; expires_on: string }[]>(
    `SELECT g.id::text AS id, g.expires_on::text AS expires_on
       FROM entitlement_grants g
      WHERE g.tenant_id = ${T} AND g.athlete_id = ? AND g.expires_on IS NOT NULL
        AND COALESCE((SELECT SUM(e.units) FROM entitlement_entries e
                       WHERE e.tenant_id = g.tenant_id AND e.grant_id = g.id
                         AND e.bucket IN ('available', 'reserved')), 0) > 0
      FOR UPDATE OF g`,
    [athlete],
  );
  const plan = freezeUnits({
    from: w.from,
    until: w.until,
    lots: lots.map((l) => ({ grantId: l.id, expiresOn: l.expires_on })),
    reservations: [],
  });
  const was = new Map(lots.map((l) => [l.id, l.expires_on]));
  const user = actorUserId(tx.actor);
  let n = 0;
  for (const x of plan.extend) {
    const inserted = await tx.em.execute<{ id: string }[]>(
      `INSERT INTO entitlement_extensions (id, tenant_id, grant_id, freeze_key, days, from_expires,
         to_expires, reason, actor_user_id, at)
       VALUES (?, ${T}, ?, ?, ?, ?::date, ?::date, ?, ?, ?)
       ON CONFLICT (tenant_id, grant_id, freeze_key) DO NOTHING RETURNING id::text AS id`,
      [
        randomUUID(),
        x.grantId,
        freezeKey(w),
        plan.days,
        was.get(x.grantId),
        x.expiresOn,
        w.reason,
        user ? fromPublicId("user", user) : null,
        tx.now.toISOString(),
      ],
    );
    if (!inserted.length) continue;
    await tx.em.execute(
      `UPDATE entitlement_grants SET expires_on = ?::date
        WHERE tenant_id = ${T} AND id = ? AND expires_on = ?::date`,
      [x.expiresOn, x.grantId, was.get(x.grantId)],
    );
    n++;
  }
  return n;
}

/**
 * Step 2 (after the freeze commits): release and cancel the athlete's bookings on sessions inside
 * the window. Answers the bookings released.
 */
export async function releaseFrozenBookings(tenantId: string, w: FreezeWindow): Promise<number> {
  const athlete = fromPublicId("athlete", w.athleteId);
  const live = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ booking_id: string }[]>(
      `SELECT booking_id::text AS booking_id FROM booking_fundings
        WHERE tenant_id = ${T} AND athlete_id = ? AND status IN ('held', 'reserved')`,
      [athlete],
    ),
  );
  if (!live.length) return 0;
  const { starts } = await scheduling.futureBookingsInternal({
    tenantId,
    bookingIds: live.map((r) => toPublicId("sessionBooking", r.booking_id)),
  });
  // shortcut: the window is compared on the session's UTC day; a session within a few hours of
  // midnight in the academy's zone may fall a day off. Upgrade with the academy zone if needed.
  const { release } = freezeUnits({
    from: w.from,
    until: w.until,
    lots: [],
    reservations: starts.map((s) => ({ bookingId: s.bookingId, startsAt: s.startsAt })),
  });
  if (!release.length) return 0;
  const released = await writeOp(
    systemActor(tenantId, "Membership freeze"),
    {
      op: "freezeRelease",
      key: `freeze-release:${bookingSetKey(release)}`,
      request: { release },
    },
    (tx) =>
      applySuspensionRelease(
        tx,
        release.map((b) => fromPublicId("sessionBooking", b)),
      ),
  );
  await scheduling.cancelBookingsInternal({ tenantId, bookingIds: release, reason: FREEZE_REASON });
  return released;
}

// ─── staff: freeze / injury pause (E.37) ─────────────────────────────────────────────────────

export interface AdminPauseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  from: string;
  until: string;
  /** `injury` when staff pause for an injury (a code only: never a diagnosis). */
  kind: "freeze" | "injury";
  reason: string;
}

export interface AdminPauseResult {
  membershipId: string;
  currentPeriodEnd: string;
  nextBillOn: string | null;
  days: number;
  lotsExtended: number;
  bookingsReleased: number;
}

/**
 * `PUT /commerce/admin/memberships/:id/pause` — the desk freezes a membership or pauses it for an
 * injury: the billing period and next bill date move out by the days, so do the athlete's session
 * lots, and bookings inside the window are released and cancelled. Staff decide, so the family's
 * freeze policy (notice, yearly cap) doesn't apply; a reason is required and audited.
 */
export const adminPauseMembership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/memberships/:id/pause",
  },
  async (req: AdminPauseRequest): Promise<AdminPauseResult> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "orders.manage");
      fromPublicId("membership", req.id);
      parseIsoDate(req.from, "from");
      parseIsoDate(req.until, "until");
      if (req.until < req.from)
        throw coded.invalidArgument(
          "commerce_pause_ends_before_it_starts",
          "The pause ends before it starts",
        );
      if (req.kind !== "freeze" && req.kind !== "injury")
        throw coded.invalidArgument(
          "commerce_kind_must_be_freeze_or_injury",
          "kind must be freeze or injury",
        );
      const reason = req.reason?.trim();
      if (!reason) throw coded.invalidArgument("commerce_give_reason", "Give a reason");
      if (reason.length > 500)
        throw coded.invalidArgument("commerce_keep_reason_short", "Keep the reason short");
      // Scope check: the membership must sit inside the caller's grants.
      const seen = await readScoped(a, (em) => em.findOne(MembershipRow, { id: req.id as never }));
      if (!seen) throw coded.notFound("commerce_membership_not_found", "membership not found");
      staff(a, "orders.manage", seen.scopePath);
      const out = await writeOp(
        userActor(a),
        { op: "adminPauseMembership", key: req.idempotencyKey, request: req },
        async (tx) => {
          const m = await tx.em.findOne(MembershipRow, { id: req.id as never });
          if (!m) throw coded.notFound("commerce_membership_not_found", "membership not found");
          if (m.status !== "active" && m.status !== "past_due")
            throw coded.failedPrecondition(
              "commerce_only_running_membership_can_be_paused",
              "Only a running membership can be paused",
            );
          const days = freezeDays({ from: req.from, until: req.until });
          const next = extendForFreeze(m.currentPeriodEnd, m.nextBillOn ?? null, days);
          const before = { periodEnd: m.currentPeriodEnd, nextBillOn: m.nextBillOn ?? null };
          m.currentPeriodEnd = next.periodEnd;
          m.nextBillOn = next.nextBillOn;
          m.updatedAt = tx.now;
          const w: FreezeWindow = {
            membershipId: m.id,
            athleteId: m.athleteId,
            from: req.from,
            until: req.until,
            reason: req.kind,
          };
          const lotsExtended = await extendLotsForFreeze(tx, w);
          await tx.audit({
            action: "membership.frozen",
            scopePath: m.scopePath,
            target: { type: "membership", id: m.id, athleteId: m.athleteId },
            changes: [
              { field: "kind", after: req.kind, class: "public" },
              { field: "from", after: req.from, class: "public" },
              { field: "until", after: req.until, class: "public" },
              {
                field: "currentPeriodEnd",
                before: before.periodEnd,
                after: m.currentPeriodEnd,
                class: "public",
              },
              {
                field: "nextBillOn",
                before: before.nextBillOn,
                after: m.nextBillOn ?? null,
                class: "public",
              },
            ],
            reason,
          });
          await tx.emit({
            topic: "commerce-notice",
            message: {
              version: 1,
              dedupeKey: `membership.paused:${m.id}:${req.from}:${req.until}`,
              tenantId: a.tenantID,
              kind: "membership_paused",
              payerUserId: m.payerUserId as string,
              athleteId: m.athleteId as string,
              refId: m.id as string,
              scopePath: m.scopePath,
              from: req.from,
              until: req.until,
              occurredAt: tx.now.toISOString(),
            },
          });
          return {
            w,
            result: {
              membershipId: m.id,
              currentPeriodEnd: m.currentPeriodEnd,
              nextBillOn: m.nextBillOn ?? null,
              days,
              lotsExtended,
            },
          };
        },
      );
      const bookingsReleased = await releaseFrozenBookings(a.tenantID, out.w);
      return { ...out.result, bookingsReleased };
    }),
);

export interface PauseSuggestion {
  /** Suggest an injury pause (from the medical status word only). */
  suggestInjuryPause: boolean;
  /** The calendar year `daysUsedThisYear` counts (today's). */
  year: number;
  /** Freeze days this membership already used in `year`; injury pauses not counted (ACA-671). */
  daysUsedThisYear: number;
}

/**
 * `GET /commerce/admin/memberships/:id/pause-suggestion` — what the desk needs before a pause:
 * whether to suggest an injury pause (only the medical status word "injured" is read, never a
 * diagnosis or note, and only for a running membership) and the freeze days the membership already
 * used this year, so the review can say what is left of the yearly allowance (ACA-671). The desk
 * decides.
 */
export const membershipPauseSuggestion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/memberships/:id/pause-suggestion",
  },
  async (req: { id: string }): Promise<PauseSuggestion> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "orders.manage");
      fromPublicId("membership", req.id);
      const m = await readScoped(a, (em) => em.findOne(MembershipRow, { id: req.id as never }));
      if (!m) throw coded.notFound("commerce_membership_not_found", "membership not found");
      const year = Number(today().slice(0, 4));
      const daysUsedThisYear = await readScoped(a, (em) => freezeDaysUsedInYear(em, m.id, year));
      if (m.status !== "active" && m.status !== "past_due")
        return { suggestInjuryPause: false, year, daysUsedThisYear };
      const { athletes } = await medical.statusFor({ athleteIds: [m.athleteId] });
      // The status word only (available | injured | cleared); the note is never read here.
      const word = athletes.find((x) => x.athleteId === m.athleteId)?.status.status;
      return {
        suggestInjuryPause: suggestInjuryPause(word === "injured" ? "injured" : "available", false),
        year,
        daysUsedThisYear,
      };
    }),
);
