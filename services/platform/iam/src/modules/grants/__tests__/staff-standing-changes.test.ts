/**
 * @file staff-standing-changes.test.ts
 * @description `iam.staffStandingChanges` (ACA-2935) against the real table: a role grant given or
 * revoked in the window is listed (ids only), a family role never is, nothing outside the window
 * is, and a window that is not one is refused. Encore suite.
 */
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";

const as = (a: AuthData) => ({ authData: a });

let T: { tenantId: string; rootScopeId: string; rootPath: string; owner: AuthData };

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "ssc group",
    slug: testSlug("ssc"),
    name: "ssc academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  T = {
    ...t,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)], name: "Owen" }),
  };
});

async function give(role: string): Promise<{ userId: string; grantId: string }> {
  const userId = newPublicId("user");
  await identity.addMembership({
    userId,
    tenantId: T.tenantId,
    personas: [],
    requireVerified: false,
  });
  const g = await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: T.rootScopeId },
    as(T.owner),
  );
  return { userId, grantId: g.id };
}

const mine = (r: { changes: { tenantId: string; userId: string }[] }) =>
  r.changes.filter((c) => c.tenantId === T.tenantId).map((c) => c.userId);

describe("staffStandingChanges", () => {
  it("lists staff grants given or revoked in the window, never a family role, ids only", async () => {
    const since = new Date(Date.now() - 1000);
    const coach = await give("coach");
    const leaver = await give("front_desk");
    const parent = await give("guardian");
    await iam.revokeGrant({ id: leaver.grantId }, as(T.owner));
    const until = new Date();
    const r = await iam.staffStandingChanges({
      since: since.toISOString(),
      until: until.toISOString(),
    });
    expect(r.truncated).toBe(false);
    const ids = mine(r);
    expect(ids).toEqual(expect.arrayContaining([coach.userId, leaver.userId]));
    expect(ids).not.toContain(parent.userId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of r.changes) expect(Object.keys(c).sort()).toEqual(["tenantId", "userId"]);
  });

  it("lists nothing of this academy for a window after its changes", async () => {
    await give("coach");
    const since = new Date();
    await new Promise((ok) => setTimeout(ok, 20));
    const r = await iam.staffStandingChanges({
      since: since.toISOString(),
      until: new Date().toISOString(),
    });
    expect(mine(r)).toEqual([]);
  });

  it("refuses a window that is not one", async () => {
    const now = new Date().toISOString();
    for (const req of [
      { since: now, until: now },
      { since: "yesterday", until: now },
      { since: now, until: new Date(Date.now() + 3_600_000).toISOString() },
    ])
      await expect(iam.staffStandingChanges(req)).rejects.toMatchObject({
        code: "invalid_argument",
      });
  });
});
