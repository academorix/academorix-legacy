import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "../../lib/testing";

/*
 * identity.memberAuthData (C10): only a system job may ask (no AuthData on the call), for an
 * allow-listed purpose; a non-member answers null. Encore test (needs the test database).
 */

describe("memberAuthData", () => {
  it("refuses a call made inside a person's request", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "mauth group",
      slug: testSlug("mauth"),
      name: "mauth academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    await expect(
      identity.memberAuthData(
        { tenantId: t.tenantId, userId: owner.userID, purpose: "ai.workflow.coach_brief" },
        { authData: owner },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("refuses an unknown purpose, even from a system job", async () => {
    await expect(
      identity.memberAuthData({
        tenantId: "ten_0000000000000000000000",
        userId: "usr_0000000000000000000000",
        purpose: "export",
      }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});
