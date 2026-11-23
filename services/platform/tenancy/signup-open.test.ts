import { beforeEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type * as EnvConfigModule from "../../lib/env-config";
import { authAs, idem, testSlug } from "../../lib/testing";
import { RULES } from "./signup";

/*
 * Self-serve sign-up is open in every environment (ACA-2170, owner decision 23 Nov). These tests
 * run the academy half with envConfig() set to the real staging-shaped and production-shaped
 * configurations: a verified account founds an academy with no invite code, on the standard
 * 15-day trial; an operator invite still issues; and the academy rate limits keep their values.
 * Needs the Encore runtime (`encore test`).
 */

const env = vi.hoisted(() => ({ name: "staging" as "staging" | "production" }));

vi.mock("../../lib/env-config", async (importOriginal) => {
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

  it("an operator invite still issues, and its code founds a standard trial", async () => {
    env.name = "production";
    const f = await account("open-invited");
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email: f.email,
      offer: null,
    });
    expect(invite.email).toBe(f.email);
    expect(code.length).toBeGreaterThanOrEqual(22);
    const created = await found(f, code);
    expect(created.plan).toMatchObject({ plan: "pro", status: "trialing", daysLeft: 15 });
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
