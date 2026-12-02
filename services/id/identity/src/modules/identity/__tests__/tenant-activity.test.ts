import { randomBytes } from "node:crypto";

import { fromPublicId, newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { testSlug } from "../../../../../../platform/service-kit/testing";
import { db } from "../../../database/database";
import { ACTIVITY_MAX_TENANTS, activityIds } from "../actions/tenant-activity";

/*
 * `tenantActivity` (internal, ACA-2633 Ops academies "Last active"): per academy, when its most
 * recently active member was last active — a time only, never who — read inside each academy's
 * own tenant context; an academy nobody has used answers null, a malformed id is absent.
 */

async function provision(label: string) {
  return tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
}

const user = (label: string) =>
  identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: "Layla Haddad",
    password: randomBytes(18).toString("base64url"),
    givenName: "Layla",
    familyName: "Haddad",
  });

describe("activityIds", () => {
  it("keeps well-formed academy ids once each, up to the limit", () => {
    const id = newPublicId("tenant");
    expect(activityIds([id, id, "not-an-id", newPublicId("user")])).toEqual([id]);
    const many = Array.from({ length: ACTIVITY_MAX_TENANTS + 3 }, () => newPublicId("tenant"));
    expect(activityIds(many)).toHaveLength(ACTIVITY_MAX_TENANTS);
  });
});

describe("identity: tenantActivity", () => {
  let busy: { tenantId: string };
  let quiet: { tenantId: string };
  const lastActive = new Date("2026-11-20T09:30:00.000Z");

  beforeAll(async () => {
    [busy, quiet] = await Promise.all([provision("taa"), provision("tab")]);
    const [early, late, other] = await Promise.all([user("tae"), user("tal"), user("tao")]);
    for (const [u, t] of [
      [early, busy],
      [late, busy],
      [other, quiet],
    ] as const)
      await identity.addMembership({
        userId: u.userId,
        tenantId: t.tenantId,
        personas: ["staff"],
        requireVerified: false,
      });
    const set = async (u: { userId: string }, at: Date | null) =>
      db.exec`UPDATE memberships SET last_active_at = ${at}
               WHERE user_id = ${fromPublicId("user", u.userId)}`;
    await set(early, new Date("2026-11-01T08:00:00.000Z"));
    await set(late, lastActive);
    await set(other, null);
  });

  it("answers the newest member activity per academy, null when nobody was active", async () => {
    const { tenants } = await identity.tenantActivity({
      tenantIds: [busy.tenantId, quiet.tenantId, "ten_malformed"],
    });
    const byId = new Map(tenants.map((t) => [t.tenantId, t.lastActiveAt]));
    expect(byId.get(busy.tenantId)).toBe(lastActive.toISOString());
    expect(byId.get(quiet.tenantId)).toBeNull();
    expect(byId.has("ten_malformed")).toBe(false);
  });

  it("answers nothing for no ids", async () => {
    expect(await identity.tenantActivity({ tenantIds: [] })).toEqual({ tenants: [] });
  });
});
