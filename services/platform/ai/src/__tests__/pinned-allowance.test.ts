import { newPublicId } from "@academorix/db";
import { afterAll, describe, expect, it } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { overridePriceClock } from "../../../tenancy/src/modules/tenancy/actions/plans";

/*
 * M5 (pricing review 2026-11-14): the ledger's allowances follow the running subscription's
 * pinned price book. A Business academy that subscribed on version 3 keeps 3,000 Sidekick credits
 * and 6 videos; a Business academy on today's list gets 2,000 and 4.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const tenantFlag = (tenantId: string, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
    country: "AE",
  });
  const owner = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("owner", t.rootPath)],
  });
  await tenantFlag(t.tenantId, "ai.credits.tokenPriced", true);
  await tenantFlag(t.tenantId, "ai.video.allowance", true);
  return { ...t, owner };
}

const meters = (who: AuthData) => ai.aiAllowances({ authData: who });

afterAll(() => overridePriceClock(null));

describe("ledger allowances follow the pinned price book (M5)", () => {
  it("a Business academy subscribed on version 3 keeps 3,000 credits and 6 videos", async () => {
    const A = await academy("pinv3");
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: A.owner });
    overridePriceClock(() => new Date("2026-11-10T09:00:00Z"));
    await tenancy.subscribeAcademyPlan(
      {
        idempotencyKey: idem(),
        plan: "business",
        interval: "month",
        successUrl: "https://app.academorix.test/settings/billing?checkout=done",
        cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
      },
      { authData: A.owner },
    );
    overridePriceClock(() => new Date("2026-11-16T09:00:00Z"));
    expect((await tenancy.planLimits({ authData: A.owner })).pinnedVersion).toBe(3);
    const m = await meters(A.owner);
    expect(m.sidekick?.allowance).toBe(3_000);
    expect(m.video?.allowance).toBe(6);
  });

  it("a Business academy without a version-3 pin gets 2,000 credits and 4 videos", async () => {
    const B = await academy("pinv4");
    await tenancy.setAcademyPlan({ plan: "business", status: "active" }, { authData: B.owner });
    const m = await meters(B.owner);
    expect(m.sidekick?.allowance).toBe(2_000);
    expect(m.video?.allowance).toBe(4);
  });
});
