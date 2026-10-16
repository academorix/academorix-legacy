import { newPublicId, withTenant } from "@academorix/db";
import { TRIAL_NURTURE, TRIAL_REMINDER_DAYS } from "@academorix/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AthleteRegisteredV1 } from "../../academy/people/events";
import type { SessionChangedV1 } from "../../academy/scheduling/events";
import type { InvoiceChangedV1 } from "../../money/commerce/events";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { onAthleteRegistered, onInvoiceChanged, onSessionChanged } from "./activation";
import { TenantPlanRow } from "./entities";
import { trialNurture, type TrialNurtureV1 } from "./events";
import { getOrm } from "./orm";
import { nurtureStepFor } from "./trial-nurture";

/*
 * Trial nurture tips from the hourly sweep: the day schedule, one send per (academy, step) however
 * often the cron runs, the skip rules (step already done → recorded `skipped`, nothing sent), no
 * tip after a plan is chosen or the trial ended or for a provisioned academy, tenant isolation.
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;

afterEach(() => vi.restoreAllMocks());

/** A self-serve academy (sign-up flow: owner grant, trial row, trialing plan). */
async function signup(label: string) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: "Layla Haddad",
    password: null,
    givenName: "Layla",
    familyName: "Haddad",
  });
  const t = await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Nurture ${label}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: testSlug(label),
    },
    { authData: authAs({ tenantID: null, userID: u.userId, name: "Layla Haddad" }) },
  );
  return { tenantId: t.tenantId, ownerId: u.userId };
}

/** Put the trial on trial day `day` (1 = sign-up day), an hour into it. */
async function onTrialDay(tenantId: string, day: number, status = "trialing") {
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const row = await em.findOneOrFail(TenantPlanRow, {});
    row.trialEndsAt = new Date(Date.now() + (16 - day) * DAY - HOUR);
    row.status = status;
    row.trialReminderDay = null;
    await em.flush();
  });
}

async function sends(tenantId: string) {
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ step: string; outcome: string }[]>(
      `SELECT step, outcome FROM trial_nurture_sends ORDER BY step`,
    ),
  );
}

function published() {
  const spy = vi.spyOn(trialNurture, "publish");
  return (tenantId: string) =>
    spy.mock.calls.map(([m]) => m as TrialNurtureV1).filter((m) => m.tenantId === tenantId);
}

describe("trial nurture schedule", () => {
  it("one tip on trial days 1, 2, 4, 8 and 13; never on a reminder day; none once ended", () => {
    const end = new Date("2026-11-17T09:00:00Z");
    const on = (day: number) => new Date(end.getTime() - (16 - day) * DAY + HOUR);
    const byDay = Object.fromEntries(
      Array.from({ length: 15 }, (_, i) => [i + 1, nurtureStepFor(end, on(i + 1))?.step ?? null]),
    );
    expect(byDay).toMatchObject({
      1: "structure",
      2: "athletes",
      3: null,
      4: "session",
      8: "coach",
      10: null,
      13: "invoice",
      14: null,
      15: null,
    });
    for (const d of TRIAL_REMINDER_DAYS) expect(byDay[d]).toBeNull();
    expect(TRIAL_NURTURE.map((s) => s.day)).toEqual([0, 1, 3, 7, 12]);
    expect(nurtureStepFor(end, end)).toBeNull();
  });
});

describe("trial nurture sweep", () => {
  it("sends the day's tip once to the billing managers, however often the cron runs", async () => {
    const out = published();
    const a = await signup("nua");
    await onTrialDay(a.tenantId, 2);
    await tenancy.trialSweep();
    await tenancy.trialSweep();
    const msgs = out(a.tenantId);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ step: "athletes", day: 1, recipientUserIds: [a.ownerId] });
    expect(await sends(a.tenantId)).toEqual([{ step: "athletes", outcome: "sent" }]);
  });

  it("skips a step that is already done: 10 athletes, a session, a coach, an invoice", async () => {
    const out = published();
    const now = () => new Date().toISOString(); // after the sign-up: earlier signals are dropped

    const ath = await signup("nub");
    for (let i = 0; i < 10; i++)
      await onAthleteRegistered({
        version: 1,
        dedupeKey: `a${i}`,
        tenantId: ath.tenantId,
        athleteId: `ath_${ath.tenantId.slice(4)}${i}`,
        occurredAt: now(),
      } as AthleteRegisteredV1);
    await onTrialDay(ath.tenantId, 2);

    const ses = await signup("nuc");
    await onSessionChanged({
      version: 1,
      dedupeKey: "s1",
      tenantId: ses.tenantId,
      eventId: `evt_${ses.tenantId.slice(4)}1`,
      kind: "created",
      status: "scheduled",
      occurredAt: now(),
    } as SessionChangedV1);
    await onTrialDay(ses.tenantId, 4);

    const inv = await signup("nud");
    await onInvoiceChanged({
      version: 1,
      dedupeKey: "i1",
      tenantId: inv.tenantId,
      kind: "issued",
      invoiceId: `inv_${inv.tenantId.slice(4)}1`,
      occurredAt: now(),
    } as InvoiceChangedV1);
    await onTrialDay(inv.tenantId, 13);

    const coach = await signup("nue");
    await withTenant(await getOrm(), { tenantID: coach.tenantId }, (em) =>
      em.execute(
        `INSERT INTO structure_staff (tenant_id, staff_id, profile, revision, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, gen_random_uuid(), ?::jsonb, 1, now())`,
        [JSON.stringify({ name: "Omar", title: "Head coach", userId: null, status: "active" })],
      ),
    );
    await onTrialDay(coach.tenantId, 8);

    // The owner's own staff record (titled coach) doesn't count as an invited coach.
    const self = await signup("nuf");
    await withTenant(await getOrm(), { tenantID: self.tenantId }, (em) =>
      em.execute(
        `INSERT INTO structure_staff (tenant_id, staff_id, profile, revision, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, gen_random_uuid(), ?::jsonb, 1, now())`,
        [JSON.stringify({ name: "Layla", title: "coach", userId: self.ownerId, status: "active" })],
      ),
    );
    await onTrialDay(self.tenantId, 8);

    await tenancy.trialSweep();
    for (const [t, step] of [
      [ath, "athletes"],
      [ses, "session"],
      [inv, "invoice"],
      [coach, "coach"],
    ] as const) {
      expect({ step, sent: out(t.tenantId) }).toEqual({ step, sent: [] });
      expect(await sends(t.tenantId)).toEqual([{ step, outcome: "skipped" }]);
    }
    expect(out(self.tenantId).map((m) => m.step)).toEqual(["coach"]);
  });

  it("an invoice signal never counts toward activation", async () => {
    const t = await signup("nug");
    await onInvoiceChanged({
      version: 1,
      dedupeKey: "i1",
      tenantId: t.tenantId,
      kind: "paid",
      invoiceId: `inv_${t.tenantId.slice(4)}1`,
      occurredAt: new Date().toISOString(),
    } as InvoiceChangedV1);
    const n = await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM trial_activation_signals`),
    );
    expect(n[0]?.n).toBe(0); // only `issued` is kept
  });

  it("no tip after a plan is chosen, after the trial ended, or for a provisioned academy", async () => {
    const out = published();
    const paid = await signup("nuh");
    await onTrialDay(paid.tenantId, 4, "active");
    const ended = await signup("nui");
    await onTrialDay(ended.tenantId, 17);

    const prov = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Provisioned",
      slug: testSlug("nuj"),
      name: "Provisioned",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    await tenancy.setAcademyPlan(
      { plan: "pro", status: "trialing" },
      { authData: authAs({ tenantID: prov.tenantId, grants: [grant("owner", prov.rootPath)] }) },
    );
    await onTrialDay(prov.tenantId, 1);

    await tenancy.trialSweep();
    for (const t of [paid.tenantId, ended.tenantId, prov.tenantId]) {
      expect(out(t)).toHaveLength(0);
      expect(await sends(t)).toEqual([]);
    }
  });
});

describe("trial nurture — tenant isolation", () => {
  it("B never sees A's send records; RLS is fail-closed", async () => {
    const a = await signup("nuk");
    await onTrialDay(a.tenantId, 1);
    await tenancy.trialSweep();
    expect(await sends(a.tenantId)).toHaveLength(1);
    expect(await sends(newPublicId("tenant"))).toEqual([]);
    const conn = (await getOrm()).em.fork().getConnection();
    const rows = await conn.execute(`SELECT count(*)::int AS n FROM trial_nurture_sends`);
    expect(rows[0]?.n).toBe(0);
  });
});
