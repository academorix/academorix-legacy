import {
  type Cadence,
  mulDivRound,
  PLAN_CADENCE_MONTHS,
  type PlanRecommendation,
  type RecommendationOffer,
  recommendPlan,
} from "@academorix/domain";
import { fromPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";

import {
  attendanceSubmitted,
  type AttendanceSubmittedV1,
} from "../../../../../../academorix/attendance/src/infra/topics";
import { guard, coded } from "#lib/errors";
import { MembershipRow, PlanRow, ProductRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { loadSettings } from "../../settings/functions/settings.function";
import { holds, me, read } from "../services/shared.service";
import { gate } from "../functions/gate.function";

/*
 * Spec 058 E.44 — plan recommendations from attendance (row 15.54). Off unless the academy turns
 * on `planRecommendations` in its commerce settings. Attendance arrives as events into a local
 * read model (attendance_marks), never a synchronous call. The answer carries value-only reason
 * codes the client words in en/ar/ru — no names — so it is safe to log or count.
 */

const CADENCES: readonly Cadence[] = ["monthly", "termly", "annual"];
/** Full months of history looked at. */
const LOOKBACK_MONTHS = 6;

// --- read model ------------------------------------------------------------------------------------

/** Upsert one row per (register, athlete); a resubmitted register overwrites, never adds. */
export async function onAttendanceSubmitted(msg: AttendanceSubmittedV1): Promise<void> {
  const eventId = tryFromPublicId("event", msg.eventId);
  if (!eventId || !msg.marks?.length) return;
  const month = `${msg.occurredAt.slice(0, 7)}-01`;
  const rows = msg.marks.flatMap((m) => {
    const athleteId = tryFromPublicId("athlete", m.athleteId);
    return athleteId
      ? [{ athleteId, attended: m.status === "present" || m.status === "late" }]
      : [];
  });
  if (!rows.length) return;
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    for (const r of rows)
      await em.execute(
        `INSERT INTO attendance_marks (tenant_id, event_id, athlete_id, month, attended, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?::date, ?, now())
         ON CONFLICT (tenant_id, event_id, athlete_id)
         DO UPDATE SET attended = EXCLUDED.attended, updated_at = now()`,
        [eventId, r.athleteId, month, r.attended],
      );
  });
}

export const _attendanceSubmitted = new Subscription(
  attendanceSubmitted,
  "commerce-attendance-marks",
  { handler: onAttendanceSubmitted },
);

/** `YYYY-MM-01` of the month `back` months before `today`'s month. */
export function monthStart(today: string, back: number): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1 - back;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

/**
 * Sessions attended in each of the last full months, oldest first, starting at the athlete's
 * first recorded register — a month before the read model knew them is unknown, not zero.
 */
export function attendedPerMonth(
  rows: readonly { month: string; attended: number; seen: number }[],
  today: string,
  lookback = LOOKBACK_MONTHS,
): number[] {
  const byMonth = new Map(rows.map((r) => [r.month.slice(0, 10), r]));
  const out: number[] = [];
  for (let back = lookback; back >= 1; back--) {
    const m = monthStart(today, back);
    const r = byMonth.get(m);
    if (!out.length && !r?.seen) continue;
    out.push(r?.attended ?? 0);
  }
  return out;
}

async function attendanceHistory(
  em: EntityManager,
  athleteUuid: string,
  today: string,
): Promise<number[]> {
  const rows = await em.execute<{ month: string; attended: string; seen: string }[]>(
    `SELECT to_char(month, 'YYYY-MM-DD') AS month,
            count(*) FILTER (WHERE attended)::text AS attended,
            count(*)::text AS seen
       FROM attendance_marks
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND athlete_id = ? AND month >= ?::date AND month < ?::date
      GROUP BY month`,
    [athleteUuid, monthStart(today, LOOKBACK_MONTHS), monthStart(today, 0)],
  );
  return attendedPerMonth(
    rows.map((r) => ({ month: r.month, attended: Number(r.attended), seen: Number(r.seen) })),
    today,
  );
}

// --- endpoint --------------------------------------------------------------------------------------

export interface PlanRecommendationWire extends PlanRecommendation {
  /** The plan or pack name, as the academy wrote it. */
  offerName: string;
  currency: string;
}

export interface MembershipRecommendationWire {
  membershipId: string;
  /** False while the academy has recommendations off; the client shows nothing. */
  enabled: boolean;
  recommendation: PlanRecommendationWire | null;
}

/**
 * `GET /commerce/memberships/:id/recommendation` — the payer, or staff with finance.manage on the
 * membership's branch. Another family's membership is not_found.
 */
export const membershipRecommendation = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/memberships/:id/recommendation",
  },
  async (req: { id: string }): Promise<MembershipRecommendationWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      fromPublicId("membership", req.id);
      return read(a, async (em) => {
        const m = await em.findOne(
          MembershipRow,
          { id: req.id as never },
          { filters: { scope: false } },
        );
        if (!m || (m.payerUserId !== a.userID && !holds(a, "finance.manage", m.scopePath)))
          throw coded.notFound("commerce_membership_not_found", "membership not found");
        const off = { membershipId: m.id, enabled: false, recommendation: null };
        const s = await loadSettings(em);
        if (!s.planRecommendations) return off;
        const on = { ...off, enabled: true };
        const cadence = m.cadence as Cadence;
        if (m.status !== "active" || !CADENCES.includes(cadence)) return on;

        const periodNet = mulDivRound(m.priceMinor, 10_000 - m.siblingDiscountBps, 10_000);
        const currentMonthlyMinor = mulDivRound(periodNet, 1, PLAN_CADENCE_MONTHS[cadence]);
        const current = m.planId ? await em.findOne(PlanRow, { id: m.planId }) : null;
        const plans = await em.find(PlanRow, { active: true, currency: m.currency });
        const packs = await em.find(ProductRow, {
          active: true,
          kind: "session_pack",
          currency: m.currency,
        });
        const names = new Map<string, string>();
        const offers: RecommendationOffer[] = [];
        for (const p of plans) {
          // shortcut: plans with regional prices are skipped (no issuer lookup here); add the
          // branch's region via resolveIssuer when a regional academy asks for recommendations.
          if (
            p.id === m.planId ||
            p.regionPrices.length ||
            !CADENCES.includes(p.cadence as Cadence)
          )
            continue;
          if (p.teamId && p.teamId !== current?.teamId) continue;
          names.set(p.id, p.name);
          offers.push({
            kind: "plan",
            id: p.id,
            cadence: p.cadence as Cadence,
            priceMinor: p.priceMinor,
            currency: p.currency,
          });
        }
        for (const p of packs) {
          if (!p.sessions || p.sessions <= 0) continue;
          names.set(p.id, p.name);
          offers.push({
            kind: "pack",
            id: p.id,
            sessions: p.sessions,
            priceMinor: p.priceMinor,
            currency: p.currency,
          });
        }

        const today = new Date().toISOString().slice(0, 10);
        const rec = recommendPlan({
          attendedPerMonth: await attendanceHistory(
            em,
            fromPublicId("athlete", m.athleteId),
            today,
          ),
          currentMonthlyMinor,
          currency: m.currency,
          offers,
        });
        return {
          ...on,
          recommendation: rec
            ? { ...rec, offerName: names.get(rec.offerId) ?? "", currency: m.currency }
            : null,
        };
      });
    }),
);
