import { randomUUID } from "node:crypto";

import {
  addDaysIso,
  addMonthsIso,
  firstCycle,
  prorate,
  prorateFirstCycle,
  upgradeAllowanceUnits,
  weeklyAllowanceUnits,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";
import { commerce, people, settings, tenancy } from "~encore/clients";

import type { AttendanceRecordedV1 } from "../../../../../../academorix/attendance/src/infra/topics";
import {
  AthleteRow,
  GuardianLinkRow,
} from "../../../../../../academorix/people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../../../academorix/people/src/database/orm";
import {
  buildTestWorld,
  draft,
  linkFamily,
  linkedAthletes,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { authAs, grant as grantOf, idem } from "#lib/testing";
import { billMemberships, runDunningFor } from "../../commerce/actions/internal.action";
import { ScopeValueRow } from "../../../../../../platform/settings/src/database/entities/entities";
import { getOrm as settingsOrm } from "../../../../../../platform/settings/src/database/orm";
import { payerFactsFrom } from "../../commerce/services/guardians.service";
import { settingsRows } from "../../settings/functions/settings-keys.function";
import { moveSuspendAfterDays } from "../../settings/services/settings-move.service";
import { dropCachedSettings } from "../../settings/functions/settings.function";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { onAttendanceRecorded } from "../listeners/consumption.listener";
import type { FundingQuoteRequest } from "../actions/funding.action";

/*
 * Billing day 1, slice 2 (owner decisions 2026-11-14):
 *   D1 / item 4   calendar-month cycles honour the plan's cycleAnchor; the first cycle is prorated
 *                 in price and sessions (sessions rounded up), and the working is shown
 *   item 5        weekly-frequency allowances grant per cycle, partial weeks at the edges
 *   item 6        a free trial per programme, once per athlete, never charged
 *   item 7        the desk books pay as you go for a family (named guardian) or a visitor (walk-in)
 *   item 9        family prices with VAT included and the VAT part, per entity
 *   item 10       ONE grace setting: reminders say "Pay by" due + grace; suspension on that day
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const HOUR = 3_600_000;
const today = () => new Date().toISOString().slice(0, 10);
/** The `day`-th of next month (YYYY-MM-DD). */
const nextMonth = (day: number) =>
  `${addMonthsIso(`${today().slice(0, 7)}-01`, 1).slice(0, 7)}-${String(day).padStart(2, "0")}`;

const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

const code = async (p: Promise<unknown>) =>
  p.then(
    () => ({ code: "ok", message: "" }),
    (e: { code?: string; message?: string }) => ({ code: e.code ?? "?", message: e.message ?? "" }),
  );

async function plan(w: World, terms: Record<string, unknown>, priceMinor = 45_000) {
  const p = await commerce.upsertPlan(
    {
      idempotencyKey: idem(),
      name: `Plan ${randomUUID().slice(0, 6)}`,
      cadence: "monthly",
      priceMinor,
      currency: "AED",
      description: "",
      active: true,
    },
    { authData: w.finance },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: p.id,
      effectiveFrom: today(),
      priceMinor,
      currency: "AED",
      terms,
    },
    { authData: w.finance },
  );
  return p;
}

const start = (w: World, planId: string, planName: string, startsOn: string, priceMinor = 45_000) =>
  commerce.startMembership(
    {
      athleteId: newPublicId("athlete"),
      payerUserId: w.family.userID,
      scopeId: w.rootScopeId,
      planId,
      planName,
      priceMinor,
      cadence: "monthly",
      startsOn,
      sourceKey: `test:${randomUUID()}`,
    },
    { authData: w.owner },
  );

const allowanceOf = async (w: World, athleteId: string) =>
  (
    await sql<{ units: number; reason: string | null; cycle_end: string }>(
      w,
      `SELECT units, reason, cycle_end::text AS cycle_end FROM entitlement_grants
        WHERE athlete_id = ? AND source = 'allowance'`,
      [fromPublicId("athlete", athleteId)],
    )
  )[0];

describe("D1 / item 4: calendar-month cycles, a prorated first cycle with its working", () => {
  it("starting on the 13th: the rest of the month in price and sessions (rounded up), renews on the 1st", async () => {
    const w = await makeWorld("s2cal");
    const p = await plan(w, {
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 8,
      cycleAnchor: "calendar_month",
    });
    const startsOn = nextMonth(13);
    const fc = firstCycle(startsOn, 1, "calendar_month");
    const want = prorateFirstCycle({
      priceMinor: 45_000,
      sessionsPerCycle: 8,
      days: fc.days,
      ofDays: fc.ofDays,
    });
    const m = await start(w, p.id, p.name, startsOn);
    expect(m.nextBillOn).toBe(fc.nextBillOn);
    expect(m.currentPeriodEnd).toBe(fc.periodEnd);
    const working = `${fc.days} of ${fc.ofDays} days: ${want.sessions} of 8 sessions`;
    expect(m.firstCycle).toMatchObject({
      prorated: true,
      days: fc.days,
      ofDays: fc.ofDays,
      priceMinor: want.priceMinor,
      ofPriceMinor: 45_000,
      sessions: want.sessions,
      ofSessions: 8,
      working,
    });
    const lot = await allowanceOf(w, m.athleteId);
    expect(lot).toMatchObject({ units: want.sessions, reason: working, cycle_end: fc.periodEnd });
    const [inv] = await sql<{ lines: { unitMinor: number; description: string }[] }>(
      w,
      `SELECT lines FROM invoices WHERE membership_id = ?`,
      [fromPublicId("membership", m.id)],
    );
    expect(inv!.lines[0]!.unitMinor).toBe(want.priceMinor);
    expect(inv!.lines[0]!.description).toContain(`prorated: ${working}`);
  });

  it("a plan anchored on the start date rolls from it: no proration", async () => {
    const w = await makeWorld("s2roll");
    const p = await plan(w, {
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 8,
      cycleAnchor: "subscription_start",
    });
    const startsOn = nextMonth(13);
    const m = await start(w, p.id, p.name, startsOn);
    expect(m.nextBillOn).toBe(addMonthsIso(startsOn, 1));
    expect(m.firstCycle).toMatchObject({ prorated: false, priceMinor: 45_000, sessions: 8 });
    expect((await allowanceOf(w, m.athleteId))!.units).toBe(8);
  });
});

describe("item 5: weekly-frequency allowances", () => {
  it("'2 times a week' grants each week of the cycle, partial weeks at the edges by allowed days", async () => {
    const w = await makeWorld("s2week");
    const p = await plan(w, {
      allowanceMode: "weekly_frequency",
      sessionsPerWeek: 2,
      allowedDays: [1, 3],
      cycleAnchor: "calendar_month",
    });
    const startsOn = nextMonth(18);
    const fc = firstCycle(startsOn, 1, "calendar_month");
    const want = weeklyAllowanceUnits({
      perWeek: 2,
      start: startsOn,
      end: fc.periodEnd,
      allowedDays: [1, 3],
      opening: true,
    }).units;
    const m = await start(w, p.id, p.name, startsOn);
    expect((await allowanceOf(w, m.athleteId))!.units).toBe(want);
    expect(m.firstCycle?.sessions).toBe(want);
  });

  it("review M3: at the renewal a week cut by the boundary is granted once, split by its allowed days", async () => {
    const w = await makeWorld("s2wkrn");
    const p = await plan(w, {
      allowanceMode: "weekly_frequency",
      sessionsPerWeek: 2,
      allowedDays: [1, 3],
      cycleAnchor: "calendar_month",
    });
    const startsOn = nextMonth(18);
    const m = await start(w, p.id, p.name, startsOn);
    await billMemberships(w.tenantId, m.nextBillOn!);
    const grants = await sql<{ units: number; cycle_end: string }>(
      w,
      `SELECT units, cycle_end::text AS cycle_end FROM entitlement_grants
        WHERE athlete_id = ? AND source = 'allowance' ORDER BY cycle_end`,
      [fromPublicId("athlete", m.athleteId)],
    );
    expect(grants).toHaveLength(2);
    const second = m.nextBillOn!;
    const secondEnd = addDaysIso(addMonthsIso(second, 1), -1);
    const first = weeklyAllowanceUnits({
      perWeek: 2,
      start: startsOn,
      end: addDaysIso(second, -1),
      allowedDays: [1, 3],
      opening: true,
    });
    const renewal = weeklyAllowanceUnits({
      perWeek: 2,
      start: second,
      end: secondEnd,
      allowedDays: [1, 3],
    });
    expect(grants.map((g) => g.units)).toEqual([first.units, renewal.units]);
    // The week across the boundary: the two cycles' shares add up to at most 2 (Mon + Wed).
    const cut = first.weeks.at(-1)!;
    const cutsTheWeek = cut.to < addDaysIso(cut.from, 6);
    // When the renewal falls on a Monday no week is cut, so each side is whole weeks and the check is on each side.
    const boundaryWeek = cutsTheWeek
      ? cut.units + renewal.weeks[0]!.units
      : Math.max(cut.units, renewal.weeks[0]!.units);
    expect(boundaryWeek).toBeLessThanOrEqual(2);
    // Whole renewal month: never more than 2 a week for the weeks whose Monday it holds, plus the
    // allowed days left in a cut first week.
    expect(renewal.units).toBeLessThanOrEqual(2 * 5);
  });
});

describe("item 10: one renewal grace for 'Pay by' and the suspension day", () => {
  it("reminders say Pay by due + 7; suspended on that day, not on day 14; the setting moves both", async () => {
    const w = await makeWorld("s2grace");
    const p = await plan(w, {
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 8,
      cycleAnchor: "calendar_month",
    });
    const m = await start(w, p.id, p.name, today());
    const [inv] = await sql<{ id: string; due_on: string }>(
      w,
      `SELECT id::text AS id, due_on::text AS due_on FROM invoices WHERE membership_id = ?`,
      [fromPublicId("membership", m.id)],
    );
    const plus = (d: number) =>
      new Date(Date.parse(`${inv!.due_on}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
    const status = async () =>
      (
        await sql<{ status: string }>(w, `SELECT status FROM memberships WHERE id = ?`, [
          fromPublicId("membership", m.id),
        ])
      )[0]!.status;
    await runDunningFor(w.tenantId, plus(3));
    // The outbox carries public ids: match the reminder by the invoice number.
    const byNumber = await sql<{ pay_by: string | null }>(
      w,
      `SELECT e.payload->>'payBy' AS pay_by FROM event_outbox e
         JOIN invoices i ON i.number = e.payload->>'number'
        WHERE e.topic = 'invoice-changed' AND e.payload->>'kind' = 'reminder' AND i.id = ?`,
      [inv!.id],
    );
    expect(byNumber.map((r) => r.pay_by)).toContain(plus(7));
    await runDunningFor(w.tenantId, plus(6));
    expect(await status()).toBe("past_due");
    await runDunningFor(w.tenantId, plus(7));
    expect(await status()).toBe("paused");

    // A 3-day grace: suspended on day 3.
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "commerce.dunning.graceDays", value: 3 },
      { authData: w.owner },
    );
    // Commerce caches settings until `settings-changed` arrives; the test doesn't wait for it.
    dropCachedSettings(w.tenantId);
    const m2 = await start(w, p.id, p.name, today());
    const [inv2] = await sql<{ due_on: string }>(
      w,
      `SELECT due_on::text AS due_on FROM invoices WHERE membership_id = ?`,
      [fromPublicId("membership", m2.id)],
    );
    const day3 = new Date(Date.parse(`${inv2!.due_on}T00:00:00Z`) + 3 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await runDunningFor(w.tenantId, day3);
    const [s2] = await sql<{ status: string }>(w, `SELECT status FROM memberships WHERE id = ?`, [
      fromPublicId("membership", m2.id),
    ]);
    expect(s2!.status).toBe("paused");
  });

  it("review M4: an old suspendAfterDays moves into the grace setting once; the form can't write it", async () => {
    const w = await makeWorld("s2m4");
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "payments.dunning.policy",
        value: { reminderDays: [0, 3], retryDays: [1], suspendAfterDays: 10, autopayNoticeDays: 3 },
      },
      { authData: w.owner },
    );
    expect(await moveSuspendAfterDays(w.tenantId)).toBe(1);
    expect(await moveSuspendAfterDays(w.tenantId)).toBe(0); // once
    dropCachedSettings(w.tenantId);
    const read = () => commerce.commerceSettings({ authData: w.finance });
    expect(await read()).toMatchObject({ graceDays: 10, dunning: { suspendAfterDays: 10 } });
    // An older client still sending suspendAfterDays in the policy: dropped, the grace stays.
    await commerce.updateCommerceSettings(
      {
        idempotencyKey: idem(),
        patch: {
          dunning: {
            reminderDays: [0],
            retryDays: [1],
            autopayNoticeDays: 3,
            suspendAfterDays: 30,
          },
        } as never,
      },
      { authData: w.owner },
    );
    dropCachedSettings(w.tenantId);
    expect((await read()).graceDays).toBe(10);
    // The one setting is written by name; a later move never overwrites it.
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { graceDays: 5 } },
      { authData: w.owner },
    );
    dropCachedSettings(w.tenantId);
    expect(await moveSuspendAfterDays(w.tenantId)).toBe(0);
    expect((await read()).graceDays).toBe(5);
    expect(
      (
        await code(
          commerce.updateCommerceSettings(
            { idempotencyKey: idem(), patch: { graceDays: 61 } },
            { authData: w.owner },
          ),
        )
      ).code,
    ).toBe("invalid_argument");
  });
});

describe("review L1: an upgrade in a prorated first cycle", () => {
  it("charges the difference for the days left as a share of the FULL cycle", async () => {
    const w = await makeWorld("s2l1");
    const terms = {
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 8,
      cycleAnchor: "calendar_month",
    };
    const p = await plan(w, terms, 45_000);
    const plus = await plan(w, terms, 60_000);
    const m = await start(w, p.id, p.name, today());
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "memberships.upgrade.effective",
        value: "immediate",
      },
      { authData: w.owner },
    );
    dropCachedSettings(w.tenantId);
    await commerce.adminUpdateMembership(
      { id: m.id, idempotencyKey: idem(), kind: "change_plan", planId: plus.id },
      { authData: w.owner },
    );
    const monthStart = `${today().slice(0, 7)}-01`;
    const want = prorate(15_000, monthStart, m.currentPeriodEnd, today());
    const lines = await sql<{ lines: { unitMinor: number; description: string }[] }>(
      w,
      `SELECT lines FROM invoices WHERE membership_id = ? ORDER BY created_at`,
      [fromPublicId("membership", m.id)],
    );
    const up = lines.map((r) => r.lines[0]!).find((l) => l.description.startsWith("Upgrade to"));
    expect(up?.unitMinor).toBe(want);
  });
});

describe("spec 058 E.38: an upgrade adds sessions now, a downgrade waits for the next cycle", () => {
  it("an upgrade grants the extra sessions for the days left, ending with the cycle; a downgrade stays pending", async () => {
    const w = await makeWorld("s2e38");
    // Anchored on the start date (as the s2roll test): the first cycle is a full one, so the
    // current period IS the full cycle the upgrade prorates over (review L1) on any calendar day.
    // Rule: upgradeNow prorates over the FULL cycle since d0486e2561 "fix(commerce): weekly
    // allowances by the Monday rule, one grace setting, full-cycle upgrades"; cycleAnchor
    // subscription_start (no first partial cycle) since d3f5d66e5c "feat(domain): billing day 1
    // slice 2 rules".
    const fixed = (n: number) => ({
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: n,
      cycleAnchor: "subscription_start",
    });
    const p = await plan(w, fixed(8), 45_000);
    const plus = await plan(w, fixed(12), 60_000);
    const less = await plan(w, fixed(4), 30_000);
    const m = await start(w, p.id, p.name, today());
    // subscription_start: the current period starts on the start date, whatever the day of month.
    expect(m.currentPeriodStart).toBe(today());
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "memberships.upgrade.effective",
        value: "immediate",
      },
      { authData: w.owner },
    );
    dropCachedSettings(w.tenantId);
    const upgradeLots = () =>
      sql<{ units: number; source: string; expires_on: string }>(
        w,
        `SELECT units, source, expires_on::text AS expires_on FROM entitlement_grants
          WHERE tenant_id = ${T} AND athlete_id = ? AND grant_key LIKE 'upgrade:%'`,
        [fromPublicId("athlete", m.athleteId)],
      );

    const up = await commerce.adminUpdateMembership(
      { id: m.id, idempotencyKey: idem(), kind: "change_plan", planId: plus.id },
      { authData: w.owner },
    );
    expect(up.plan.id).toBe(plus.id); // now, not from the next period
    expect(up.pendingPlan).toBeNull();
    const extra = upgradeAllowanceUnits({
      fromUnits: 8,
      toUnits: 12,
      periodStart: m.currentPeriodStart,
      periodEnd: m.currentPeriodEnd,
      today: today(),
    });
    expect(extra).toBeGreaterThan(0);
    // Upgraded on the first day of a full cycle: every day is left, so the whole difference (12 - 8).
    expect(extra).toBe(4);
    expect(await upgradeLots()).toEqual([
      { units: extra, source: "allowance", expires_on: m.currentPeriodEnd },
    ]);

    const down = await commerce.adminUpdateMembership(
      { id: m.id, idempotencyKey: idem(), kind: "change_plan", planId: less.id },
      { authData: w.owner },
    );
    expect(down.plan.id).toBe(plus.id); // the cheaper plan starts with the next cycle
    expect(down.pendingPlan?.id).toBe(less.id);
    expect(await upgradeLots()).toHaveLength(1); // nothing granted or taken back mid-cycle
  });
});

describe("item 6: a free trial per programme, once per athlete", () => {
  it("grants the programme's trial sessions once, never charged; they fund a booking there", async () => {
    const P = await buildTestWorld("s2trial");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "booking.funding", value: "entitlements" },
      { authData: P.owner },
    );
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "trial.sessions",
        value: { default: 0, programmes: { [P.teams.u10.scopePath]: 2 } },
      },
      { authData: P.owner },
    );
    const created = await people.createAthlete(draft(P.teams.u10.id) as never, {
      authData: P.frontDesk,
    });
    const guardianId = created.guardians[0]!.userId;
    const athlete = created.athlete.id;
    const grant = (programmePath: string, over: Record<string, unknown> = {}, as = P.frontDesk) =>
      commerce.grantTrial(
        {
          idempotencyKey: idem(),
          athleteId: athlete,
          programmePath,
          payerUserId: guardianId,
          ...over,
        },
        { authData: as },
      );
    const none = await code(grant(P.teams.swim.scopePath));
    expect(none.code).toBe("failed_precondition");
    expect(none.message).toMatch(/no free trial/);
    // Review L4: an unknown child is not_found; a named payer must be the child's guardian.
    expect(
      (await code(grant(P.teams.u10.scopePath, { athleteId: newPublicId("athlete") }))).code,
    ).toBe("not_found");
    const notGuardian = await code(
      grant(P.teams.u10.scopePath, { payerUserId: newPublicId("user") }),
    );
    expect(notGuardian.code).toBe("failed_precondition");
    expect(notGuardian.message).toMatch(/guardian of this child/);
    // A desk with reach over the other branch only: the programme path is not theirs.
    const marinaDesk = authAs({
      tenantID: P.tenantId,
      userID: newPublicId("user"),
      name: "Marina Desk",
      grants: [grantOf("front_desk", P.branch2.path)],
    });
    expect((await code(grant(P.teams.u10.scopePath, {}, marinaDesk))).code).toBe(
      "permission_denied",
    );
    // …and naming a programme in its own branch doesn't reach a child of the other branch.
    expect((await code(grant(P.teams.u10b.scopePath, {}, marinaDesk))).code).toBe("not_found");
    const g = await grant(P.teams.u10.scopePath);
    expect(g.units).toBe(2);
    const again = await code(grant(P.teams.u10.scopePath));
    expect(again.message).toMatch(/already had the free trial/);
    const T2 = { tenantID: P.tenantId };
    const orders = await withTenant(await getOrm(), T2, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM orders`),
    );
    expect(orders[0]!.n).toBe("0");
    const startsAt = new Date(Date.now() + 72 * HOUR).toISOString();
    const f = await commerce.reserveFunding(
      {
        athleteId: athlete,
        payerUserId: guardianId,
        bookingId: newPublicId("sessionBooking"),
        session: {
          sessionId: newPublicId("event"),
          kind: "training",
          scopePath: P.teams.u10.scopePath,
          startsAt,
          date: startsAt.slice(0, 10),
        },
      },
      { authData: P.guardianAuth(guardianId) },
    );
    expect(f).toMatchObject({ source: "trial", units: 1 });
  });
});

/** A booking funding the desk might reserve: pay as you go for a 100.00 AED session. */
/** Athletes linked to each world's family (re-review M: a family pays only for its own child). */
const families = new WeakMap<World, { next: () => string }>();

async function paygAcademy(label: string, terms: Record<string, unknown>) {
  const w = await makeWorld(label);
  families.set(w, await linkedAthletes(w.tenantId, w.family.userID, 8));
  await sql(
    w,
    `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
     VALUES (?, ${T}, ?::ltree, 1, current_date, ?::jsonb, now())`,
    [randomUUID(), w.rootPath, JSON.stringify(terms)],
  );
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "booking.funding", value: "entitlements" },
    { authData: w.owner },
  );
  const rate = await commerce.createPaygRate(
    { idempotencyKey: idem(), name: "Drop-in" },
    { authData: w.owner },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: rate.id,
      effectiveFrom: today(),
      priceMinor: 10_000,
      currency: "AED",
    },
    { authData: w.owner },
  );
  return w;
}

const ask = (
  w: World,
  athleteId = families.get(w)?.next() ?? newPublicId("athlete"),
): FundingQuoteRequest => {
  const startsAt = new Date(Date.now() + 72 * HOUR).toISOString();
  return {
    athleteId,
    paygAuthorized: true,
    session: {
      sessionId: newPublicId("event"),
      kind: "training",
      scopePath: w.rootPath,
      startsAt,
      date: startsAt.slice(0, 10),
    },
  };
};

async function linkGuardian(
  w: World,
  athleteId: string,
  userId: string,
  status: "active" | "pending_claim" | "suspended" = "active",
) {
  await withTenant(await peopleOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(GuardianLinkRow, {
      tenantId: w.tenantId as never,
      athleteId: athleteId as never,
      userId: userId as never,
      relationship: "father",
      isPrimary: true,
      order: 0,
      consents: {} as never,
      consentLog: [] as never,
      custodyNote: null,
      canPickUp: true,
      communication: {} as never,
      status,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await em.flush();
  });
}

describe("item 7: the desk books pay as you go for a family or a visitor", () => {
  it("a visitor paying on the spot: invoiced to the walk-in payer, confirmed at once, the invoice to collect", async () => {
    const w = await paygAcademy("s2desk", { paygMode: "online" });
    const booking = newPublicId("sessionBooking");
    const q = await commerce.quoteFunding(
      { ...ask(w), paygCollect: "desk" },
      { authData: w.frontDesk },
    );
    expect(q).toMatchObject({ source: "payg", paygAvailable: true });
    expect(q.familyPrice).toMatchObject({ amountMinor: 10_500, vatMinor: 500, vatIncluded: true });
    const f = await commerce.reserveFunding(
      { ...ask(w), paygCollect: "desk", bookingId: booking },
      { authData: w.frontDesk },
    );
    expect(f.paymentDue).toBeNull();
    expect(f.invoiceToCollect).toMatchObject({ amountMinor: 10_500, currency: "AED" });
    const c = await commerce.confirmFunding({ bookingId: booking }, { authData: w.frontDesk });
    expect(c.status).toBe("reserved");
    // The desk takes cash: paid; the receipt follows the paid invoice.
    await commerce.recordInvoicePayment(
      {
        id: f.invoiceToCollect!.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: 10_500,
        reference: "DESK-1",
      },
      { authData: w.finance },
    );
    const paid = await sql<{ n: string }>(
      w,
      `SELECT COUNT(*)::text AS n FROM event_outbox WHERE topic = 'invoice-changed'
          AND payload->>'kind' = 'paid'`,
    );
    expect(Number(paid[0]!.n)).toBeGreaterThanOrEqual(1);
  });

  it("collected on arrival for a named guardian: no invoice until the register marks the child", async () => {
    const w = await paygAcademy("s2arr", { paygMode: "online" });
    const athlete = newPublicId("athlete");
    const req = {
      ...ask(w, athlete),
      paygCollect: "arrival" as const,
      payerUserId: w.family.userID,
    };
    // Not this child's guardian: refused.
    const stranger = await code(
      commerce.reserveFunding(
        { ...req, bookingId: newPublicId("sessionBooking") },
        { authData: w.frontDesk },
      ),
    );
    expect(stranger.message).toMatch(/guardian of this child/);
    await linkGuardian(w, athlete, w.family.userID);
    const booking = newPublicId("sessionBooking");
    const f = await commerce.reserveFunding(
      { ...req, bookingId: booking },
      { authData: w.frontDesk },
    );
    expect(f).toMatchObject({ source: "payg", paymentDue: null, invoiceToCollect: null });
    await commerce.confirmFunding({ bookingId: booking }, { authData: w.frontDesk });
    const orders = async () =>
      Number((await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM orders`))[0]!.n);
    expect(await orders()).toBe(0);
    const id = `aev-${randomUUID()}`;
    const mark: AttendanceRecordedV1 = {
      version: 1,
      dedupeKey: id,
      attendanceEventId: id,
      tenantId: w.tenantId,
      eventId: req.session.sessionId,
      athleteId: athlete,
      teamId: newPublicId("team"),
      scopePath: w.rootPath,
      status: "present",
      chargeable: true,
      revision: 1,
      occurredAt: new Date().toISOString(),
    };
    await onAttendanceRecorded(mark);
    expect(await orders()).toBe(1);
  });

  it("only staff book it: a family's request for desk collection is refused", async () => {
    const w = await paygAcademy("s2deskf", { paygMode: "online" });
    const r = await code(
      commerce.reserveFunding(
        {
          ...ask(w),
          payerUserId: w.family.userID,
          paygCollect: "desk",
          bookingId: newPublicId("sessionBooking"),
        },
        { authData: w.family },
      ),
    );
    expect(r.code).toBe("permission_denied");
  });

  it("review H1: staff can't name a payer outside desk pay as you go, even a real guardian", async () => {
    const w = await paygAcademy("s2h1", { paygMode: "online" });
    const athlete = newPublicId("athlete");
    await linkGuardian(w, athlete, w.family.userID);
    const req = { ...ask(w, athlete), payerUserId: w.family.userID };
    const reserved = await code(
      commerce.reserveFunding(
        { ...req, bookingId: newPublicId("sessionBooking") },
        { authData: w.frontDesk },
      ),
    );
    expect(reserved.code).toBe("permission_denied");
    expect(reserved.message).toMatch(/Only the family books as the payer/);
    expect((await code(commerce.quoteFunding(req, { authData: w.frontDesk }))).code).toBe(
      "permission_denied",
    );
    // Nobody was invoiced, nothing was held.
    expect((await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM orders`))[0]!.n).toBe("0");
    expect(
      (await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM booking_fundings`))[0]!.n,
    ).toBe("0");
    // The family books as itself; the desk names the guardian only with desk collection.
    const desk = await commerce.reserveFunding(
      { ...req, paygCollect: "arrival", bookingId: newPublicId("sessionBooking") },
      { authData: w.frontDesk },
    );
    expect(desk.source).toBe("payg");
  });

  it("review M1: a suspended guardian link can't be the payer; a pending one can", async () => {
    const w = await paygAcademy("s2m1", { paygMode: "online" });
    const suspended = newPublicId("athlete");
    await linkGuardian(w, suspended, w.family.userID, "suspended");
    const refused = await code(
      commerce.reserveFunding(
        {
          ...ask(w, suspended),
          paygCollect: "arrival",
          payerUserId: w.family.userID,
          bookingId: newPublicId("sessionBooking"),
        },
        { authData: w.frontDesk },
      ),
    );
    expect(refused.code).toBe("failed_precondition");
    expect(refused.message).toMatch(/guardian of this child/);
    const pending = newPublicId("athlete");
    await linkGuardian(w, pending, w.family.userID, "pending_claim");
    const f = await commerce.reserveFunding(
      {
        ...ask(w, pending),
        paygCollect: "arrival",
        payerUserId: w.family.userID,
        bookingId: newPublicId("sessionBooking"),
      },
      { authData: w.frontDesk },
    );
    expect(f.source).toBe("payg");
  });

  it("review M2: a walk-in visitor's in-time cancel is refunded the way they paid, never to the walk-in wallet", async () => {
    const w = await paygAcademy("s2m2", { paygMode: "online" });
    const booking = newPublicId("sessionBooking");
    const f = await commerce.reserveFunding(
      { ...ask(w), paygCollect: "desk", bookingId: booking },
      { authData: w.frontDesk },
    );
    await commerce.confirmFunding({ bookingId: booking }, { authData: w.frontDesk });
    await commerce.recordInvoicePayment(
      {
        id: f.invoiceToCollect!.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: 10_500,
        reference: "DESK-M2",
      },
      { authData: w.finance },
    );
    // Three days ahead: well before the cancellation deadline.
    const out = await commerce.releaseFunding({ bookingId: booking }, { authData: w.frontDesk });
    expect(out.status).toBe("released");
    const refunds = await sql<{ destination: string; status: string; amount_minor: string }>(
      w,
      `SELECT destination, status, amount_minor::text AS amount_minor FROM refunds`,
    );
    expect(refunds).toEqual([
      { destination: "cash", status: "pending_approval", amount_minor: "10500" },
    ]);
    // No credit note, no wallet credit: nothing was processed yet.
    expect(
      (await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM credit_notes`))[0]!.n,
    ).toBe("0");
    const alerts = await sql<{ kind: string; amount_minor: string }>(
      w,
      `SELECT kind, amount_minor::text AS amount_minor FROM finance_alerts`,
    );
    expect(alerts).toEqual([{ kind: "walk_in_refund_due", amount_minor: "10500" }]);
  });

  it("review M6: 'collect now' at the desk while the academy is paused: refused, no invoice", async () => {
    const w = await paygAcademy("s2m6", { paygMode: "online" });
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: w.owner });
    await tenancy.devExpireTrial({ authData: w.owner });
    expect(await tenancy.planState({ tenantId: w.tenantId })).toMatchObject({ readOnly: true });
    const r = await code(
      commerce.reserveFunding(
        { ...ask(w), paygCollect: "desk", bookingId: newPublicId("sessionBooking") },
        { authData: w.frontDesk },
      ),
    );
    expect(r.code).toBe("failed_precondition");
    expect((await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM orders`))[0]!.n).toBe("0");
    expect((await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM invoices`))[0]!.n).toBe(
      "0",
    );
    await tenancy.setAcademyPlan({ plan: "pro" }, { authData: w.owner });
  });
});

describe("item 9: family prices with VAT included, per business entity", () => {
  it("UAE shows VAT included with its part; an entity set to exclude shows net; invoices say which", async () => {
    const w = await paygAcademy("s2vat", { paygMode: "online" });
    const q = await commerce.quoteFunding(
      { ...ask(w), payerUserId: w.family.userID, clientCaps: ["pay_sheet"] },
      { authData: w.family },
    );
    expect(q.familyPrice).toEqual({
      vatIncluded: true,
      rateBps: 500,
      amountMinor: 10_500,
      netMinor: 10_000,
      vatMinor: 500,
      totalMinor: 10_500,
      currency: "AED",
    });
    const f = await commerce.reserveFunding(
      {
        ...ask(w),
        payerUserId: w.family.userID,
        clientCaps: ["pay_sheet"],
        bookingId: newPublicId("sessionBooking"),
      },
      { authData: w.family },
    );
    const inv = await commerce.familyInvoice(
      { id: f.paymentDue!.invoiceId },
      { authData: w.family },
    );
    expect(inv.pricesVatIncluded).toBe(true);
    expect(inv.lines[0]).toMatchObject({
      total: { amountMinor: 10_500 },
      tax: { amountMinor: 500 },
    });

    expect(inv.issuerEntityId).toMatch(/^ent_/);
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "commerce.prices.vatIncluded",
        value: { [inv.issuerEntityId!]: false },
      },
      { authData: w.owner },
    );
    // Commerce caches settings until `settings-changed` arrives; the test doesn't wait for it.
    dropCachedSettings(w.tenantId);
    const q2 = await commerce.quoteFunding(
      { ...ask(w), payerUserId: w.family.userID, clientCaps: ["pay_sheet"] },
      { authData: w.family },
    );
    expect(q2.familyPrice).toMatchObject({
      vatIncluded: false,
      amountMinor: 10_000,
      vatMinor: 500,
    });
  });
});

describe("item 8: the plans and packs that fit a child, priced as the family sees them", () => {
  it("a guardian sees offers for their child's programme and age, VAT included; another family can't", async () => {
    const P = await buildTestWorld("s2offer");
    // A UAE business entity for the academy, so prices carry 5% VAT.
    const ae = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Offers Academy LLC",
        country: "AE",
        type: "company",
        vatNumber: "100123456700003",
        crNumber: "CN-7654321",
        address: "Dubai",
      },
      { authData: P.owner },
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: ae.id, patch: { assignedScopeIds: [P.rootScopeId] } },
      { authData: P.owner },
    );
    const created = await people.createAthlete(draft(P.teams.u10.id) as never, {
      authData: P.frontDesk,
    });
    for (const g of created.guardians) await P.claim(g.userId);
    const guardian = P.guardianAuth(created.guardians[0]!.userId);
    const athleteId = created.athlete.id;
    const offer = async (name: string, eligibility: Record<string, unknown>) => {
      const p = await commerce.upsertPlan(
        {
          idempotencyKey: idem(),
          name,
          cadence: "monthly",
          priceMinor: 40_000,
          currency: "AED",
          description: "",
          active: true,
        },
        { authData: P.finance },
      );
      await commerce.publishPriceVersion(
        {
          idempotencyKey: idem(),
          offerId: p.id,
          effectiveFrom: today(),
          priceMinor: 40_000,
          currency: "AED",
          terms: {
            allowanceMode: "fixed_cycle",
            sessionsPerCycle: 8,
            cycleAnchor: "calendar_month",
          },
          eligibility,
        },
        { authData: P.finance },
      );
      return p.id;
    };
    const fits = await offer("U10 plan", { scopePaths: [P.teams.u10.scopePath] });
    const tooYoung = await offer("Seniors plan", { minAge: 14 });
    const otherTeam = await offer("Swim plan", { scopePaths: [P.teams.swim.scopePath] });
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "session_pack",
        name: "5 sessions",
        description: "",
        priceMinor: 25_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: 5,
        active: true,
      },
      { authData: P.finance },
    );
    const r = await commerce.childOffers({ athleteId }, { authData: guardian });
    const ids = r.plans.map((x) => x.id);
    expect(ids).toContain(fits);
    expect(ids).not.toContain(tooYoung);
    expect(ids).not.toContain(otherTeam);
    const offered = r.plans.find((x) => x.id === fits)!;
    expect(offered.price).toMatchObject({
      vatIncluded: true,
      amountMinor: 42_000,
      vatMinor: 2_000,
    });
    expect(offered.joiningToday.working).toMatch(/ of \d+ days: \d+ of 8 sessions/);
    expect(offered.joiningToday.familyPrice.totalMinor).toBeLessThanOrEqual(42_000);
    expect(r.packs.find((x) => x.name === "5 sessions")).toMatchObject({
      credits: 5,
      price: { amountMinor: 26_250, vatMinor: 1_250 },
    });
    // Another family: not_found (no existence leak).
    const stranger = P.guardianAuth(newPublicId("user"), "Stranger");
    expect((await code(commerce.childOffers({ athleteId }, { authData: stranger }))).code).toBe(
      "not_found",
    );
  });
});

describe("review L5: a pack is priced in its own currency", () => {
  it("a USD pack shows in USD; once the child's issuer is a UAE entity (AED only) it is not offered", async () => {
    const P = await buildTestWorld("s2l5");
    const created = await people.createAthlete(draft(P.teams.u10.id) as never, {
      authData: P.frontDesk,
    });
    for (const g of created.guardians) await P.claim(g.userId);
    const guardian = P.guardianAuth(created.guardians[0]!.userId);
    const athleteId = created.athlete.id;
    const pack = (name: string, currency: string, priceMinor: number) =>
      commerce.upsertProduct(
        {
          idempotencyKey: idem(),
          kind: "session_pack",
          name,
          description: "",
          priceMinor,
          currency,
          returnWindowDays: null,
          variants: [],
          sessions: 5,
          active: true,
        },
        { authData: P.finance },
      );
    await pack("5 sessions AED", "AED", 25_000);
    await pack("5 sessions USD", "USD", 7_000);
    // No invoicing entity yet: each pack in its own currency (no VAT registration, no VAT).
    const before = await commerce.childOffers({ athleteId }, { authData: guardian });
    expect(before.packs.find((x) => x.name === "5 sessions USD")!.price).toMatchObject({
      currency: "USD",
      amountMinor: 7_000,
    });
    expect(before.packs.find((x) => x.name === "5 sessions AED")!.price.currency).toBe("AED");
    // A UAE entity issues for the academy: it issues AED only, so the USD pack is dropped.
    const ae = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Currency Academy LLC",
        country: "AE",
        type: "company",
        vatNumber: "100123456700003",
        crNumber: "CN-7654322",
        address: "Dubai",
      },
      { authData: P.owner },
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: ae.id, patch: { assignedScopeIds: [P.rootScopeId] } },
      { authData: P.owner },
    );
    const after = await commerce.childOffers({ athleteId }, { authData: guardian });
    expect(after.packs.map((x) => x.name)).toEqual(["5 sessions AED"]);
    expect(after.packs[0]!.price).toMatchObject({ currency: "AED", amountMinor: 26_250 });
  });
});

describe("re-review M: paying as yourself needs a guardian link or being the athlete", () => {
  it("a staff member who joined a child (booking as themself) can't be the payer; no payer is fine", async () => {
    const w = await paygAcademy("s2rrm", { paygMode: "online" });
    const athlete = newPublicId("athlete");
    await linkFamily(w.tenantId, w.family.userID, [athlete]);
    // The waitlist books as whoever joined, with no grants (authAs(joinedBy)).
    const joiner = authAs({ tenantID: w.tenantId, userID: newPublicId("user"), name: "Waitlist" });
    const refused = await code(
      commerce.reserveFunding(
        {
          ...ask(w, athlete),
          payerUserId: joiner.userID,
          clientCaps: ["pay_sheet"],
          bookingId: newPublicId("sessionBooking"),
        },
        { authData: joiner },
      ),
    );
    expect(refused.code).toBe("permission_denied");
    expect(refused.message).toMatch(/guardian, or the athlete themself/);
    // A suspended guardian is refused the same way.
    const suspended = newPublicId("athlete");
    await linkFamily(w.tenantId, joiner.userID!, [suspended], "suspended");
    expect(
      (
        await code(
          commerce.quoteFunding(
            { ...ask(w, suspended), payerUserId: joiner.userID },
            { authData: joiner },
          ),
        )
      ).code,
    ).toBe("permission_denied");
    expect((await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM orders`))[0]!.n).toBe("0");
    // The child's guardian pays as themself.
    const f = await commerce.reserveFunding(
      {
        ...ask(w, athlete),
        payerUserId: w.family.userID,
        clientCaps: ["pay_sheet"],
        bookingId: newPublicId("sessionBooking"),
      },
      { authData: w.family },
    );
    expect(f.source).toBe("payg");
  });
});

describe("final review 2 / 3: the grace copies stay inside 0–60", () => {
  it("an old suspendAfterDays of 90 becomes a grace of 60 (settings move and former row)", async () => {
    const w = await makeWorld("fr2cap");
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "payments.dunning.policy",
        value: { reminderDays: [0], retryDays: [1], suspendAfterDays: 90, autopayNoticeDays: 3 },
      },
      { authData: w.owner },
    );
    expect(await moveSuspendAfterDays(w.tenantId)).toBe(1);
    dropCachedSettings(w.tenantId);
    expect((await commerce.commerceSettings({ authData: w.finance })).graceDays).toBe(60);
    // A former commerce_settings row with 90: its rows carry 60, never a value the Registry refuses.
    const rows = settingsRows(w.tenantId, {
      dunning: { reminderDays: [0], retryDays: [1], suspendAfterDays: 90 },
    });
    expect(rows.find((r) => r.key === "commerce.dunning.graceDays")?.value).toBe(60);
    const policy = rows.find((r) => r.key === "payments.dunning.policy");
    expect(policy).toBeDefined();
    expect((policy!.value as Record<string, unknown>).suspendAfterDays).toBeUndefined();
  });

  it("a stored grace outside 0–60 doesn't lock the form: a patch without graceDays saves", async () => {
    const w = await makeWorld("fr2form");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "commerce.dunning.graceDays", value: 30 },
      { authData: w.owner },
    );
    // A value from before the range (written straight to the store, as an old row would be).
    await withTenant(await settingsOrm(), { tenantID: w.tenantId }, (em) =>
      em.nativeUpdate(
        ScopeValueRow,
        { key: "commerce.dunning.graceDays" } as never,
        { value: 90 } as never,
      ),
    );
    dropCachedSettings(w.tenantId);
    expect((await commerce.commerceSettings({ authData: w.finance })).graceDays).toBe(90);
    const saved = await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { maxInstalments: 4 } },
      { authData: w.owner },
    );
    expect(saved.maxInstalments).toBe(4);
    // Setting it is still checked.
    expect(
      (
        await code(
          commerce.updateCommerceSettings(
            { idempotencyKey: idem(), patch: { graceDays: 90 } },
            { authData: w.owner },
          ),
        )
      ).code,
    ).toBe("invalid_argument");
  });
});

describe("final review 4: people unreachable is unavailable, a definite answer is the answer", () => {
  it("an outage answers unavailable; people's own refusal answers no", async () => {
    const outage = await code(
      payerFactsFrom(() => Promise.reject(APIError.unavailable("people is down"))),
    );
    expect(outage.code).toBe("unavailable");
    expect(outage.message).toMatch(/couldn't check who pays/);
    expect((await code(payerFactsFrom(() => Promise.reject(new Error("ECONNRESET"))))).code).toBe(
      "unavailable",
    );
    expect(
      await payerFactsFrom(() => Promise.reject(APIError.invalidArgument("bad athlete id"))),
    ).toEqual({ guardian: false, self: false });
    expect(await payerFactsFrom(() => Promise.resolve({ guardian: true, self: false }))).toEqual({
      guardian: true,
      self: false,
    });
  });
});

describe("final review 5: who pays as themself", () => {
  it("the athlete's own login pays for themself; a pending guardian pays; a stranger can't", async () => {
    const P = await buildTestWorld("fr5self");
    const created = await people.createAthlete(draft(P.teams.u10.id) as never, {
      authData: P.frontDesk,
    });
    const athleteId = created.athlete.id;
    const own = newPublicId("user");
    await withTenant(await peopleOrm(), { tenantID: P.tenantId }, (em) =>
      em.nativeUpdate(AthleteRow, { id: athleteId } as never, { userId: own } as never),
    );
    const startsAt = new Date(Date.now() + 72 * HOUR).toISOString();
    const quote = (userId: string) =>
      code(
        commerce.quoteFunding(
          {
            athleteId,
            payerUserId: userId,
            session: {
              sessionId: newPublicId("event"),
              kind: "training",
              scopePath: P.teams.u10.scopePath,
              startsAt,
              date: startsAt.slice(0, 10),
            },
          },
          { authData: authAs({ tenantID: P.tenantId, userID: userId, name: "Caller" }) },
        ),
      );
    // G-1: the draft athlete is 9, and an own login under 13 pays for nothing.
    expect((await quote(own)).code).toBe("permission_denied");
    const born = new Date();
    born.setUTCFullYear(born.getUTCFullYear() - 14);
    await withTenant(await peopleOrm(), { tenantID: P.tenantId }, (em) =>
      em.nativeUpdate(
        AthleteRow,
        { id: athleteId } as never,
        { dateOfBirth: born.toISOString().slice(0, 10) } as never,
      ),
    );
    expect((await quote(own)).code).toBe("ok");
    expect((await quote(newPublicId("user"))).code).toBe("permission_denied");
    // A guardian whose link is still pending (invite not claimed) pays as themself.
    const pendingGuardian = newPublicId("user");
    await linkFamily(P.tenantId, pendingGuardian, [athleteId], "pending_claim");
    expect((await quote(pendingGuardian)).code).toBe("ok");
  });
});
