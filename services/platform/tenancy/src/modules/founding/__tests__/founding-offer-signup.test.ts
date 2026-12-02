import { uuidv7, withTenant } from "@academorix/db";
import {
  FOUNDING_OFFER_DEFAULTS,
  OFFER_NOTICE_MARGIN_DAYS,
  effectivePlanStatus,
  offerLockedUntil,
} from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type * as EnvConfigModule from "#lib/env-config";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { SIGNUP_CLOSED_MESSAGE } from "../../../../../../id/identity/src/modules/signup/services/signup-gate.service";
import { overrideSignupInviteOnly } from "../../../../../../id/identity/src/modules/signup/actions/signup-policy.action";
import { db } from "../../../infra/database";
import { accountNotice, trialReminder } from "../../../infra/topics";
import { fakeStripeBilling } from "../../../__tests__/fake-stripe-billing";
import {
  claimFoundingPlace,
  overrideAutoFounding,
  overrideOfferClock,
} from "../services/founding-grants.service";
import { overrideFoundingTerms } from "../services/founding-terms.service";
import { getOrm } from "../../../database/orm";

/*
 * The offer clock is fixed here, and the terms pinned to the settings' defaults (12 months free on
 * Pro, 10 places; ACA-2135) so a concurrent settings test never changes them.
 */
const IN_OFFER_WINDOW = new Date("2026-11-20T09:00:00Z");
beforeAll(() => {
  overrideOfferClock(() => IN_OFFER_WINDOW);
  overrideFoundingTerms(FOUNDING_OFFER_DEFAULTS);
});
afterAll(() => {
  overrideOfferClock(null);
  overrideFoundingTerms(null);
  overrideSignupInviteOnly(null);
  overrideAutoFounding(null);
});

/*
 * Founding with an offer invite through the real path (L13 review, test gap 1): the operator
 * issues an invite carrying `founding_2026`, the founder signs up with its code, and the academy's
 * plan view then carries the offer: free on Pro for its months (ACA-2135). Sign-up is open in `encore
 * test` (envConfig().signupOpen), so this file runs outside the sandbox, as staging and production
 * do, and pins the Ops setting `signup.inviteOnly` per describe (identity's signup-policy.ts seam).
 * Needs the Encore runtime (`encore test`).
 */

vi.mock("#lib/env-config", async (importOriginal) => {
  const real = await importOriginal<typeof EnvConfigModule>();
  return { ...real, envConfig: () => ({ ...real.envConfig(), signupOpen: false }) };
});

const KEY = "founding_2026";

async function freeAllOfferPlaces(): Promise<void> {
  await db.exec`UPDATE founding_offer_grants SET cleared_at = now() WHERE cleared_at IS NULL`;
  await db.exec`
    UPDATE academy_invites SET revoked_at = now()
     WHERE offer IS NOT NULL AND redeemed_at IS NULL AND revoked_at IS NULL`;
}

/** A verified account with no academy yet, and an operator invite bound to its address. */
async function invitedFounder(label: string, offer: string | null) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Layla Haddad",
    password: null,
    givenName: "Layla",
    familyName: "Haddad",
  });
  const { invite, code } = await tenancy.opsIssueAcademyInvite({
    operatorId: "usr_op",
    email,
    offer,
  });
  return {
    email,
    userId: u.userId,
    invite,
    code,
    auth: authAs({ tenantID: null, userID: u.userId, name: "Layla Haddad" }),
  };
}

const found = (f: Awaited<ReturnType<typeof invitedFounder>>, country: string, code = f.code) =>
  tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: "Oryx Football Academy",
      sports: ["football"],
      country,
      language: "en",
      slug: `oryx-${testSlug("o")}`,
      inviteCode: code,
    },
    { authData: f.auth },
  );

/** The founding `plan.changed` audit message published for the academy. */
const foundingAudit = (publish: { mock: { calls: unknown[][] } }, tenantId: string) =>
  publish.mock.calls
    .map(([m]) => m as { tenantId: string; action: string; changes: { field: string }[] })
    .find((m) => m.tenantId === tenantId && m.action === "plan.changed");

/**
 * The founder as the console sees them: the academy's owner grant at its root. The plan view shows
 * the founding offer only to people who manage billing (L13 review), so a bare user sees none.
 */
async function ownerOf(tenantId: string, userId: string) {
  const root = await tenancy.rootScope({ authData: authAs({ tenantID: tenantId }) });
  return authAs({ tenantID: tenantId, userID: userId, grants: [grant("owner", root.path)] });
}

beforeEach(freeAllOfferPlaces);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(freeAllOfferPlaces);

describe("founding with an offer invite (the real path)", () => {
  // Invite-only ON (the Ops setting), automatic founding off: the invite alone decides the offer.
  beforeAll(() => {
    overrideSignupInviteOnly(true);
    overrideAutoFounding(false);
  });

  it("is invite-only here: no code is refused", async () => {
    const f = await invitedFounder("fnocode", null);
    await expect(found(f, "AE", "")).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a UAE academy holds the offer: free for 12 months on Pro, first charge after them", async () => {
    const f = await invitedFounder("fae", KEY);
    const publish = vi.spyOn(auditRecorded, "publish");
    const created = await found(f, "AE");
    const owner = await ownerOf(created.tenantId, f.userId);
    const plan = await tenancy.academyPlan({ authData: owner });
    expect(plan.offer).toEqual({
      key: KEY,
      plan: "pro",
      monthly: { amountMinor: 0, currency: "AED" },
      yearly: { amountMinor: 0, currency: "AED" },
      lockMonths: 12,
      lockedUntil: expect.any(String),
      free: true,
      firstChargeAt: plan.offer!.lockedUntil,
      noticeDays: 30,
      applies: true,
      notApplicable: null,
    });
    expect(created.plan.offer).toMatchObject({ key: KEY, applies: true });
    // The grant made at redemption now names the academy.
    const g = await db.queryRow<{ tenant_id: string | null }>`
      SELECT tenant_id FROM founding_offer_grants
       WHERE invite_id = ${f.invite.id}::uuid AND cleared_at IS NULL`;
    expect(g?.tenant_id).toBe(created.tenantId);
    // The founding audit carries the offer (finding 3) and the monthly amount during it: 0, free.
    expect(foundingAudit(publish, created.tenantId)?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "offer", after: KEY }),
        expect.objectContaining({ field: "amountMinor", after: 0 }),
        expect.objectContaining({ field: "currency", after: "AED" }),
      ]),
    );
  });

  it("a Saudi academy holds the same free offer, in SAR", async () => {
    const f = await invitedFounder("fsa", KEY);
    const created = await found(f, "SA");
    const plan = await tenancy.academyPlan({
      authData: await ownerOf(created.tenantId, f.userId),
    });
    expect(plan.pricing).toMatchObject({ priceBook: "high", currency: "SAR" });
    expect(plan.offer).toMatchObject({
      monthly: { amountMinor: 0, currency: "SAR" },
      yearly: { amountMinor: 0, currency: "SAR" },
      free: true,
      applies: true,
      notApplicable: null,
    });
  });

  it("an invite without the offer founds at list price, with no offer on the plan", async () => {
    const f = await invitedFounder("fnone", null);
    const created = await found(f, "AE");
    expect(created.plan.offer).toBeNull();
  });

  it("redeemed after the places were lowered: founded on the standard path, and the audit says why", async () => {
    // The invite is issued with places left; an operator then lowers the places setting below what
    // is held. The founder is founded, never refused, without the offer (ACA-2135: no closing date,
    // the places are the only limit).
    const f = await invitedFounder("flate", KEY);
    await db.exec`
      INSERT INTO founding_offer_grants (id, offer, tenant_id, invite_id, granted_by)
      VALUES (${uuidv7()}, ${KEY}, ${`ten_fill_${testSlug("f")}`}, null, 'usr_test')`;
    const publish = vi.spyOn(auditRecorded, "publish");
    overrideFoundingTerms({ ...FOUNDING_OFFER_DEFAULTS, maxGrants: 1 });
    const created = await found(f, "AE").finally(() =>
      overrideFoundingTerms(FOUNDING_OFFER_DEFAULTS),
    );
    expect(created.plan.offer).toBeNull();
    expect(foundingAudit(publish, created.tenantId)?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "offerNotGranted", after: `${KEY}: offer_full` }),
      ]),
    );
    const g = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM founding_offer_grants WHERE invite_id = ${f.invite.id}::uuid`;
    expect(g?.n).toBe(0);
  });
});

/* ------------------------------------------------------------------------------------------------
 * ACA-2135 (owner scope, 23 Nov): "Sign-up by invitation only" is an Ops setting, OFF by default, so
 * self-serve sign-up is open; founding is automatic while places remain, with no card; once they
 * are used up, the standard trial. The places are claimed under the offer's lock.
 * --------------------------------------------------------------------------------------------- */

const DAY_MS = 86_400_000;

/** A verified account with no academy and no invitation. */
async function selfServeFounder(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Omar Saleh",
    password: null,
    givenName: "Omar",
    familyName: "Saleh",
  });
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: "Omar Saleh" }),
  };
}

const foundOpen = (f: Awaited<ReturnType<typeof selfServeFounder>>, country = "AE") =>
  tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: "Falcon Swim Club",
      sports: ["swimming"],
      country,
      language: "en",
      slug: `falcon-${testSlug("s")}`,
    },
    { authData: f.auth },
  );

/** Take `n` places with grants that name no real academy (other founding academies). */
async function takePlaces(n: number): Promise<void> {
  for (let i = 0; i < n; i++)
    await db.exec`
      INSERT INTO founding_offer_grants (id, offer, tenant_id, invite_id, granted_by)
      VALUES (${uuidv7()}, ${KEY}, ${`ten_held_${testSlug("h")}`}, null, 'usr_test')`;
}

const liveGrants = async (tenantIds: string[]) =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM founding_offer_grants
       WHERE cleared_at IS NULL AND tenant_id = ANY(${tenantIds}::text[])`
  )?.n ?? 0;

const planRow = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<
      {
        plan: string;
        status: string;
        trial_ends_at: string;
        offer: string | null;
        offer_granted_at: string | null;
        offer_notice_sent_at: string | null;
      }[]
    >(
      `SELECT plan, status, trial_ends_at, offer, offer_granted_at, offer_notice_sent_at FROM tenant_plans`,
    );
    return r!;
  });

describe("ACA-2135: open sign-up (invite-only off) and automatic founding", () => {
  let billing: ReturnType<typeof fakeStripeBilling> | undefined;
  beforeAll(() => {
    overrideSignupInviteOnly(false);
    overrideAutoFounding(true);
  });
  afterEach(() => {
    billing?.restore();
    billing = undefined;
  });

  it("self-serve sign-up works with no invitation, and the academy is founding: Pro free for 12 months, no card", async () => {
    // ACA-2170 added `captcha` (Turnstile) to the answer; this file pins `open` and the shape.
    expect(await identity.signupAvailability()).toEqual({
      open: true,
      captcha: expect.any(Boolean),
      passwordCaptcha: expect.any(Boolean),
    });
    const f = await selfServeFounder("open1");
    billing = fakeStripeBilling();
    const publish = vi.spyOn(auditRecorded, "publish");
    const before = Date.now();
    const created = await foundOpen(f);
    const plan = await tenancy.academyPlan({ authData: await ownerOf(created.tenantId, f.userId) });
    expect(plan).toMatchObject({ plan: "pro", status: "trialing" });
    expect(plan.offer).toMatchObject({ key: KEY, plan: "pro", free: true, applies: true });
    // The free period IS the trial: it ends when the 12 months end, not after 15 days.
    expect(plan.trialEndsAt).toBe(plan.offer!.lockedUntil);
    expect(Date.parse(plan.trialEndsAt!)).toBeGreaterThan(before + 360 * DAY_MS);
    expect(plan.daysLeft).toBeGreaterThan(360);
    // ACA-2135 (train 20m e2e): the screens show founding copy, never "15-day trial … 365 days".
    expect(plan.trialKind).toBe("founding");
    // A member who doesn't manage billing sees no offer, yet still knows it is the founding period.
    const coach = authAs({ tenantID: created.tenantId, userID: f.userId, grants: [] });
    const other = await tenancy.academyPlan({ authData: coach });
    expect(other).toMatchObject({ offer: null, trialKind: "founding" });
    // No card, no checkout, no customer, no price: nothing reached the billing provider.
    expect(billing.sent()).toEqual([]);
    expect(await liveGrants([created.tenantId])).toBe(1);
    const audit = foundingAudit(publish, created.tenantId) as unknown as {
      reason: string;
      changes: { field: string; after: unknown }[];
    };
    expect(audit.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "offer", after: KEY })]),
    );
    expect(audit.reason).toMatch(/founding academy, 12 months free on pro, no card/);
  });

  it("the 11th academy gets the standard 15-day trial, and the audit says why", async () => {
    await takePlaces(9);
    const tenth = await foundOpen(await selfServeFounder("tenth"));
    expect(tenth.plan.offer).toMatchObject({ key: KEY, free: true });
    expect(tenth.plan.trialKind).toBe("founding");
    expect((await planRow(tenth.tenantId)).offer).toBe(KEY);
    const publish = vi.spyOn(auditRecorded, "publish");
    const before = Date.now();
    const eleventh = await foundOpen(await selfServeFounder("eleventh"));
    const row = await planRow(eleventh.tenantId);
    expect(row).toMatchObject({ plan: "pro", status: "trialing", offer: null });
    const ends = Date.parse(row.trial_ends_at);
    expect(ends).toBeGreaterThanOrEqual(before + 15 * DAY_MS - 60_000);
    expect(ends).toBeLessThanOrEqual(Date.now() + 15 * DAY_MS + 60_000);
    expect(await liveGrants([eleventh.tenantId])).toBe(0);
    expect(eleventh.plan).toMatchObject({ trialKind: "trial", offer: null });
    expect(eleventh.plan.daysLeft).toBeGreaterThanOrEqual(14);
    expect(foundingAudit(publish, eleventh.tenantId)?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "offerNotGranted", after: `${KEY}: offer_full` }),
      ]),
    );
  });

  it("ACA-2175: a used code is ignored: the academy is founded, on the standard trial", async () => {
    // The offer invite is issued while a place is free (issuing one past the places is refused),
    // then spent by someone else; only then are the places used up, so this sign-up can't found.
    const f = await invitedFounder("used", KEY);
    await db.exec`UPDATE academy_invites SET redeemed_at = now(), redeemed_by = 'usr_other' WHERE id = ${f.invite.id}`;
    await takePlaces(10);
    const created = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Falcon Swim Club",
        sports: ["swimming"],
        country: "AE",
        language: "en",
        slug: `falcon-${testSlug("s")}`,
        inviteCode: f.code,
      },
      { authData: f.auth },
    );
    expect(created.plan).toMatchObject({ trialKind: "trial", offer: null });
    expect(await liveGrants([created.tenantId])).toBe(0);
  });

  it("ACA-2175: a database error while redeeming the code fails the sign-up, and a retry works", async () => {
    const f = await invitedFounder("dberr", KEY);
    const foundWithCode = () =>
      tenancy.createAcademy(
        {
          idempotencyKey: idem(),
          name: "Falcon Swim Club",
          sports: ["swimming"],
          country: "AE",
          language: "en",
          slug: `falcon-${testSlug("s")}`,
          inviteCode: f.code,
        },
        { authData: f.auth },
      );
    const real = db.queryRow.bind(db);
    const spy = vi
      .spyOn(db, "queryRow")
      .mockImplementation(((s: TemplateStringsArray, ...v: unknown[]) =>
        s.join("").includes("academy_invites")
          ? Promise.reject(new Error("connection terminated"))
          : real(s, ...(v as never[]))) as never);
    try {
      await expect(foundWithCode()).rejects.toBeDefined();
    } finally {
      spy.mockRestore();
    }
    // Nothing was founded and the code is still unspent: the retry redeems it and holds the grant.
    const created = await foundWithCode();
    expect(created.plan.offer).toMatchObject({ key: KEY, free: true });
    expect(await liveGrants([created.tenantId])).toBe(1);
  });

  it("two concurrent sign-ups for the last place: exactly one becomes founding", async () => {
    await takePlaces(9);
    const [a, b] = await Promise.all([selfServeFounder("racea"), selfServeFounder("raceb")]);
    const created = await Promise.all([foundOpen(a), foundOpen(b)]);
    const rows = await Promise.all(created.map((c) => planRow(c.tenantId)));
    expect(rows.filter((r) => r.offer === KEY)).toHaveLength(1);
    expect(rows.filter((r) => r.offer === null)).toHaveLength(1);
    expect(await liveGrants(created.map((c) => c.tenantId))).toBe(1);
  });

  it("the claim itself is race-safe: eight claims for one place, one grant", async () => {
    await takePlaces(9);
    const ids = Array.from({ length: 8 }, (_, i) => `ten_claim_${i}_${testSlug("c")}`);
    const now = new Date();
    const claims = await Promise.all(
      ids.map((id) => claimFoundingPlace(id, "usr_test", FOUNDING_OFFER_DEFAULTS, now)),
    );
    expect(claims.filter((c) => c.offer === KEY)).toHaveLength(1);
    expect(claims.filter((c) => c.refused === "offer_full")).toHaveLength(7);
    expect(await liveGrants(ids)).toBe(1);
  });

  it("no card and no charge inside the 12 months; the card request comes 30 (+1) days before the end, once; without a card it lapses read-only, never charged", async () => {
    const f = await selfServeFounder("nocard");
    billing = fakeStripeBilling();
    const created = await foundOpen(f);
    const row = await planRow(created.tenantId);
    const grantedAt = new Date(row.offer_granted_at!);
    const end = offerLockedUntil(FOUNDING_OFFER_DEFAULTS, grantedAt);
    expect(new Date(row.trial_ends_at).toISOString()).toBe(end.toISOString());
    // Never read-only inside the free months (the standard trial would have ended on day 15).
    for (const days of [16, 100, 300])
      expect(
        effectivePlanStatus("trialing", end, new Date(grantedAt.getTime() + days * DAY_MS)),
      ).toBe("trialing");
    expect(effectivePlanStatus("trialing", end, new Date(end.getTime() + 1000))).toBe("read_only");
    expect((await tenancy.planState({ tenantId: created.tenantId })).readOnly).toBe(false);

    const notices = vi.spyOn(accountNotice, "publish");
    const mine = () =>
      notices.mock.calls
        .map(([m]) => m)
        .filter((m) => m.tenantId === created.tenantId && m.kind === "founding_first_charge");
    const sweepAt = async (at: Date) => {
      overrideOfferClock(() => at);
      try {
        await tenancy.foundingNoticeSweep();
      } finally {
        overrideOfferClock(() => IN_OFFER_WINDOW);
      }
    };
    const lead = (FOUNDING_OFFER_DEFAULTS.noticeDays + OFFER_NOTICE_MARGIN_DAYS) * DAY_MS;
    // Six months in, and a day before the notice period (with its margin) opens: nothing.
    await sweepAt(new Date(grantedAt.getTime() + 182 * DAY_MS));
    await sweepAt(new Date(end.getTime() - lead - DAY_MS));
    expect(mine()).toHaveLength(0);
    expect((await planRow(created.tenantId)).offer_notice_sent_at).toBeNull();
    // 31 days before the end: the card request goes out, naming the end of the free months.
    await sweepAt(new Date(end.getTime() - lead + 3_600_000));
    expect(mine()).toHaveLength(1);
    expect(mine()[0]).toMatchObject({
      plan: "pro",
      trialEndsAt: end.toISOString(),
      currency: "AED",
    });
    expect(mine()[0]!.amountMinor).toBeGreaterThan(0);
    expect(
      Date.parse(mine()[0]!.trialEndsAt!) - (end.getTime() - lead + 3_600_000),
    ).toBeGreaterThanOrEqual(FOUNDING_OFFER_DEFAULTS.noticeDays * DAY_MS);
    // Once: the next sweeps send nothing more.
    await sweepAt(new Date(end.getTime() - 10 * DAY_MS));
    expect(mine()).toHaveLength(1);
    // The free months end without a card: the trial rule makes it read-only. Nothing is charged.
    await withTenant(await getOrm(), { tenantID: created.tenantId }, (em) =>
      em.execute(`UPDATE tenant_plans SET trial_ends_at = now() - interval '1 minute'`),
    );
    await tenancy.trialSweep();
    expect((await planRow(created.tenantId)).status).toBe("read_only");
    expect((await tenancy.planState({ tenantId: created.tenantId })).readOnly).toBe(true);
    expect(billing.sent()).toEqual([]);
  });

  it("the local-only founding choice (e2e journey 01) picks either path per address, once, whatever the places", async () => {
    // Places left, but this address asked for the standard trial.
    const t = await selfServeFounder("devtrial");
    await tenancy.devFoundingChoice({ email: t.email.toUpperCase(), founding: false });
    const trial = await foundOpen(t);
    expect(trial.plan).toMatchObject({ trialKind: "trial", offer: null, status: "trialing" });
    expect(await liveGrants([trial.tenantId])).toBe(0);
    // Places used up, but this address asked to be founding.
    await takePlaces(10);
    const f = await selfServeFounder("devfounding");
    await tenancy.devFoundingChoice({ email: f.email, founding: true });
    const founding = await foundOpen(f);
    expect(founding.plan).toMatchObject({ trialKind: "founding", status: "trialing" });
    expect((await planRow(founding.tenantId)).offer).toBe(KEY);
    // Without a choice the places rule applies again: full, so the standard trial.
    const after = await foundOpen(await selfServeFounder("devnone"));
    expect(after.plan.trialKind).toBe("trial");
  });

  it("the 15-day trial reminders never reach a founding academy: its free months end with the founding notice", async () => {
    const f = await selfServeFounder("noremind");
    const created = await foundOpen(f);
    const reminders = vi.spyOn(trialReminder, "publish");
    const mine = () => reminders.mock.calls.filter(([m]) => m.tenantId === created.tenantId);
    // Day 10 and day 14 of a 15-day trial ending at the same moment: 5 days, then 1 day left.
    for (const left of [5, 1]) {
      await withTenant(await getOrm(), { tenantID: created.tenantId }, (em) =>
        em.execute(
          `UPDATE tenant_plans SET trial_ends_at = now() + make_interval(days => ${left}, hours => -1)`,
        ),
      );
      await tenancy.trialSweep();
    }
    expect(mine()).toEqual([]);
    expect(await planRow(created.tenantId)).toMatchObject({ status: "trialing", offer: KEY });
  });

  it("a founding academy that checks out on another plan inside its free months still gets the first-charge notice, once, at that plan's price", async () => {
    const f = await selfServeFounder("starter");
    billing = fakeStripeBilling();
    const created = await foundOpen(f);
    const owner = await ownerOf(created.tenantId, f.userId);
    const grantedAt = new Date((await planRow(created.tenantId)).offer_granted_at!);
    const end = offerLockedUntil(FOUNDING_OFFER_DEFAULTS, grantedAt);
    // The real checkout, on Starter (not the offer's plan): the free months are the trial.
    await tenancy.subscribeAcademyPlan(
      {
        idempotencyKey: idem(),
        plan: "starter",
        interval: "month",
        successUrl: "https://app.academorix.test/settings/billing?checkout=done",
        cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
      },
      { authData: owner },
    );
    expect(billing.calls("checkout")[0]!.trialEnd!.toISOString()).toBe(end.toISOString());
    const listPrice = billing.calls("price")[0]!;
    expect(listPrice).toMatchObject({ plan: "starter", interval: "month" });
    expect(listPrice.amountMinor).toBeGreaterThan(0);
    expect((await planRow(created.tenantId)).offer_notice_sent_at).toBeNull();

    const notices = vi.spyOn(accountNotice, "publish");
    const mine = () =>
      notices.mock.calls
        .map(([m]) => m)
        .filter((m) => m.tenantId === created.tenantId && m.kind === "founding_first_charge");
    const sweepAt = async (at: Date) => {
      overrideOfferClock(() => at);
      try {
        await tenancy.foundingNoticeSweep();
      } finally {
        overrideOfferClock(() => IN_OFFER_WINDOW);
      }
    };
    const lead = (FOUNDING_OFFER_DEFAULTS.noticeDays + OFFER_NOTICE_MARGIN_DAYS) * DAY_MS;
    // 32 days before the first charge: not yet.
    await sweepAt(new Date(end.getTime() - lead - DAY_MS));
    expect(mine()).toHaveLength(0);
    // 31 days before: exactly one notice, naming the first charge and Starter's monthly price.
    await sweepAt(new Date(end.getTime() - lead + 3_600_000));
    expect(mine()).toHaveLength(1);
    expect(mine()[0]).toMatchObject({
      plan: "starter",
      trialEndsAt: end.toISOString(),
      amountMinor: listPrice.amountMinor,
      currency: "AED",
    });
    expect((await planRow(created.tenantId)).offer_notice_sent_at).not.toBeNull();
    // Once: later sweeps send nothing more.
    await sweepAt(new Date(end.getTime() - 10 * DAY_MS));
    expect(mine()).toHaveLength(1);
  });
});

describe("ACA-2135: invite-only on (the Ops setting)", () => {
  beforeAll(() => {
    overrideSignupInviteOnly(true);
    overrideAutoFounding(true);
  });

  it("refuses a new account with the closed message, and an academy without a code", async () => {
    expect(await identity.signupAvailability()).toEqual({
      open: false,
      captcha: expect.any(Boolean),
      passwordCaptcha: expect.any(Boolean),
    });
    await expect(
      identity.registerAccount({
        email: `${testSlug("closed")}@example.test`,
        firstName: "Nadia",
        lastName: "Karim",
        password: null,
        callbackURL: "http://localhost:3200/sign-up?verified=1",
        locale: "en",
      }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: SIGNUP_CLOSED_MESSAGE });
    const f = await selfServeFounder("closedac");
    await expect(foundOpen(f)).rejects.toMatchObject({ code: "failed_precondition" });
  });
});
