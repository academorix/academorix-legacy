import { FOUNDING_OFFERS } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type * as EnvConfigModule from "../../lib/env-config";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { auditRecorded } from "../audit/events";
import { db } from "./db";

import { overrideOfferClock } from "./founding-grants";

/*
 * The grant rules (cap, deadline) are judged on the offer clock, fixed inside the offer window here
 * (L13 re-review): these tests run the same before and after 31 December 2026, never skip.
 */
const IN_OFFER_WINDOW = new Date("2026-11-20T09:00:00Z");
beforeAll(() => overrideOfferClock(() => IN_OFFER_WINDOW));
afterAll(() => overrideOfferClock(null));

/*
 * Founding with an offer invite through the real path (L13 review, test gap 1): the operator
 * issues an invite carrying `founding_2026`, the founder signs up with its code, and the academy's
 * plan view then carries the offer, priced for the founder's market. Sign-up is open in every
 * environment (envConfig().signupOpen, ACA-2170), so this file forces invite-only mode to prove
 * the invite path still works.
 * Needs the Encore runtime (`encore test`).
 */

vi.mock("../../lib/env-config", async (importOriginal) => {
  const real = await importOriginal<typeof EnvConfigModule>();
  return { ...real, envConfig: () => ({ ...real.envConfig(), signupOpen: false }) };
});

const KEY = "founding_2026";
const OFFER = FOUNDING_OFFERS[KEY];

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

  it("a UAE academy holds the offer: AED 249 a month, 2,988 a year, inside the lock", async () => {
    const f = await invitedFounder("fae", KEY);
    const publish = vi.spyOn(auditRecorded, "publish");
    const created = await found(f, "AE");
    const owner = await ownerOf(created.tenantId, f.userId);
    const plan = await tenancy.academyPlan({ authData: owner });
    expect(plan.offer).toEqual({
      key: KEY,
      plan: "pro",
      monthly: { amountMinor: 24_900, currency: "AED" },
      yearly: { amountMinor: 298_800, currency: "AED" },
      lockMonths: 12,
      lockedUntil: expect.any(String),
      applies: true,
      notApplicable: null,
    });
    expect(created.plan.offer).toMatchObject({ key: KEY, applies: true });
    // The grant made at redemption now names the academy.
    const g = await db.queryRow<{ tenant_id: string | null }>`
      SELECT tenant_id FROM founding_offer_grants
       WHERE invite_id = ${f.invite.id}::uuid AND cleared_at IS NULL`;
    expect(g?.tenant_id).toBe(created.tenantId);
    // The founding audit carries the offer (finding 3) and the monthly amount it gives the
    // academy's market (confirming read).
    expect(foundingAudit(publish, created.tenantId)?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "offer", after: KEY }),
        expect.objectContaining({ field: "amountMinor", after: 24_900 }),
        expect.objectContaining({ field: "currency", after: "AED" }),
      ]),
    );
  });

  it("a Saudi academy holds the offer at its SAR founding price", async () => {
    const f = await invitedFounder("fsa", KEY);
    const created = await found(f, "SA");
    const plan = await tenancy.academyPlan({
      authData: await ownerOf(created.tenantId, f.userId),
    });
    expect(plan.pricing).toMatchObject({ priceBook: "high", currency: "SAR" });
    expect(plan.offer).toMatchObject({
      monthly: { amountMinor: 24_900, currency: "SAR" },
      yearly: { amountMinor: 298_800, currency: "SAR" },
      applies: true,
      notApplicable: null,
    });
  });

  it("an invite without the offer founds at list price, with no offer on the plan", async () => {
    const f = await invitedFounder("fnone", null);
    const created = await found(f, "AE");
    expect(created.plan.offer).toBeNull();
  });

  it("redeemed after the deadline: founded at list price, and the founding audit says why", async () => {
    // The invite is issued in time; the founder signs up after 31 December 2026 (Gulf time). Only
    // the offer clock moves (L13 re-review: never the process clock), so the invite keeps its
    // normal expiry and the founder is founded, at list price, never refused.
    const f = await invitedFounder("flate", KEY);
    const publish = vi.spyOn(auditRecorded, "publish");
    overrideOfferClock(() => new Date(Date.parse(OFFER.grantableUntil) + 60_000));
    const created = await found(f, "AE").finally(() => overrideOfferClock(() => IN_OFFER_WINDOW));
    expect(created.plan.offer).toBeNull();
    expect(foundingAudit(publish, created.tenantId)?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "offerNotGranted", after: `${KEY}: offer_closed` }),
      ]),
    );
    const g = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM founding_offer_grants WHERE invite_id = ${f.invite.id}::uuid`;
    expect(g?.n).toBe(0);
  });
});
