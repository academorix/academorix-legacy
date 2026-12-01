import { FOUNDING_OFFER_DEFAULTS } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { accounts as identity, tenancy } from "~encore/clients";

import type * as EnvConfigModule from "#lib/env-config";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { db } from "../infra/database";
import { overrideOfferClock } from "../modules/founding/services/founding-grants.service";
import { overrideFoundingTerms } from "../modules/founding/services/founding-terms.service";
import { RULES } from "../modules/tenancy/actions/signup.action";

// The offer's rules are judged on the offer clock, fixed inside the offer window (as the
// founding-offer sign-up tests do), so these tests run the same on any date.
beforeAll(() => overrideOfferClock(() => new Date("2026-11-20T09:00:00Z")));
afterAll(() => overrideOfferClock(null));

// ACA-2135: founding is automatic while places remain (founding-offer-signup.test.ts covers it).
// These tests are about the sign-up gate and the standard trial, so the offer has no places here,
// except where a test gives it its default places back.
const NO_PLACES = { ...FOUNDING_OFFER_DEFAULTS, maxGrants: 0 };
beforeEach(() => overrideFoundingTerms(NO_PLACES));
afterAll(() => overrideFoundingTerms(null));

const KEY = "founding_2026";

async function freeAllOfferPlaces(): Promise<void> {
  await db.exec`UPDATE founding_offer_grants SET cleared_at = now() WHERE cleared_at IS NULL`;
  await db.exec`
    UPDATE academy_invites SET revoked_at = now()
     WHERE offer IS NOT NULL AND redeemed_at IS NULL AND revoked_at IS NULL`;
}
beforeEach(freeAllOfferPlaces);
afterEach(() => vi.restoreAllMocks());
afterAll(freeAllOfferPlaces);

/*
 * Self-serve sign-up is open in every environment (ACA-2170, owner decision 23 Nov; since ACA-2135
 * the Ops setting `signup.inviteOnly`, OFF by default, decides outside a sandbox). These tests run
 * the academy half with envConfig() set to the real staging-shaped and production-shaped
 * configurations: a verified account founds an academy with no invite code, on the standard
 * 15-day trial once the founding places are taken; an operator invite still issues; and the
 * academy rate limits keep their values.
 * Needs the Encore runtime (`encore test`).
 */

const env = vi.hoisted(() => ({ name: "staging" as "staging" | "production" }));

vi.mock("#lib/env-config", async (importOriginal) => {
  const real = await importOriginal<typeof EnvConfigModule>();
  return {
    ...real,
    envConfig: () => real.configFor(env.name, "https://example-academorix-abcd.encr.app/"),
  };
});

beforeEach(() => {
  env.name = "staging";
});

async function account(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Layla Haddad",
    password: null,
    givenName: "Layla",
    familyName: "Haddad",
  });
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: "Layla Haddad" }),
  };
}

const found = (f: Awaited<ReturnType<typeof account>>, inviteCode?: string) =>
  tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: "Oryx Football Academy",
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: `oryx-${testSlug("o")}`,
      ...(inviteCode ? { inviteCode } : {}),
    },
    { authData: f.auth },
  );

describe("founding an academy with sign-up open", () => {
  it.each(["staging", "production"] as const)(
    "%s: no invite code is needed, and the trial is the standard 15 days",
    async (name) => {
      env.name = name;
      const f = await account(`open-${name}`);
      const created = await found(f);
      expect(created.plan).toMatchObject({ plan: "pro", status: "trialing", daysLeft: 15 });
    },
  );

  it("no code gives the standard 15-day trial and no offer", async () => {
    env.name = "production";
    const created = await found(await account("open-nocode"));
    expect(created.plan).toMatchObject({ plan: "pro", status: "trialing", daysLeft: 15 });
    expect(created.plan.offer).toBeNull();
  });
});

describe("an invite code given while sign-up is open", () => {
  const redeemedAt = async (inviteId: string) =>
    (
      await db.queryRow<{ redeemed_at: Date | null }>`
        SELECT redeemed_at FROM academy_invites WHERE id = ${inviteId}::uuid`
    )?.redeemed_at;

  it("is redeemed: the founding grant it carries reaches the academy, and the invite is used", async () => {
    env.name = "production";
    overrideFoundingTerms(FOUNDING_OFFER_DEFAULTS);
    const f = await account("open-offer");
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email: f.email,
      offer: KEY,
    });
    expect(invite.email).toBe(f.email);
    expect(code.length).toBeGreaterThanOrEqual(22);
    expect(await redeemedAt(invite.id)).toBeNull();
    const created = await found(f, code);
    expect(created.plan).toMatchObject({ plan: "pro", status: "trialing" });
    expect(created.plan.offer).toMatchObject({ key: KEY, applies: true });
    expect(await redeemedAt(invite.id)).not.toBeNull();
    const g = await db.queryRow<{ tenant_id: string | null }>`
      SELECT tenant_id FROM founding_offer_grants
       WHERE invite_id = ${invite.id}::uuid AND cleared_at IS NULL`;
    expect(g?.tenant_id).toBe(created.tenantId);
    const root = await tenancy.rootScope({ authData: authAs({ tenantID: created.tenantId }) });
    const plan = await tenancy.academyPlan({
      authData: authAs({
        tenantID: created.tenantId,
        userID: f.userId,
        grants: [grant("owner", root.path)],
      }),
    });
    expect(plan.offer).toMatchObject({ key: KEY, plan: "pro", applies: true });
  });

  it("a bad code is ignored: the academy is founded on the standard trial", async () => {
    env.name = "production";
    const created = await found(await account("open-badcode"), "x".repeat(30));
    expect(created.plan).toMatchObject({ plan: "pro", status: "trialing", daysLeft: 15 });
    expect(created.plan.offer).toBeNull();
    const short = await found(await account("open-shortcode"), "nope");
    expect(short.plan).toMatchObject({ plan: "pro", status: "trialing", daysLeft: 15 });
  });

  it("an already-used code is ignored: the second founder gets the standard trial", async () => {
    env.name = "staging";
    const first = await account("open-used-1");
    const { code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email: first.email,
      offer: null,
    });
    await found(first, code);
    const second = await account("open-used-2");
    const created = await found(second, code);
    expect(created.plan).toMatchObject({ plan: "pro", status: "trialing", daysLeft: 15 });
    expect(created.plan.offer).toBeNull();
  });
});

describe("academy rate limits are unchanged", () => {
  it("pins the existing rules", () => {
    expect(RULES).toEqual({
      slugIp: { bucket: "slug-ip", max: 120, windowMs: 3_600_000 },
      academyUser: { bucket: "academy-user", max: 3, windowMs: 86_400_000 },
      orgAcademyUser: { bucket: "org-academy-user", max: 10, windowMs: 86_400_000 },
      organizationUser: { bucket: "organization-user", max: 5, windowMs: 86_400_000 },
      academyIp: { bucket: "academy-ip", max: 10, windowMs: 86_400_000 },
    });
  });
});
