import { uuidv7 } from "@academorix/db";
import { FOUNDING_OFFER_DEFAULTS } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type * as EnvConfigModule from "../../lib/env-config";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { auditRecorded } from "../audit/events";
import { db } from "./db";

import { overrideOfferClock } from "./founding-grants";
import { overrideFoundingTerms } from "./founding-terms";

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
});

/*
 * Founding with an offer invite through the real path (L13 review, test gap 1): the operator
 * issues an invite carrying `founding_2026`, the founder signs up with its code, and the academy's
 * plan view then carries the offer: free on Pro for its months (ACA-2135). Sign-up is open in `encore
 * test` (envConfig().signupOpen), so this file runs it invite-only, as staging and production do.
 * Needs the Encore runtime (`encore test`).
 */

vi.mock("../../lib/env-config", async (importOriginal) => {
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
