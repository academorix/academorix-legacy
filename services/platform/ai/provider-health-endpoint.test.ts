import { newPublicId } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ai, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, testSlug } from "../../lib/testing";
import { AI_PROVIDERS } from "./config";
import { fakeAi } from "./fake-ai";

/*
 * GET /ai/operator/providers (AI-D10, ACA-1389): the Ops health line per AI provider. Operator-only
 * (roster member, fresh second factor, not inside an Impersonation Session), one row per provider,
 * and it reads what is recorded only: no provider is ever called, so Ops can poll it every minute.
 */

let member: AuthData;
let owner: AuthData;

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let llm: ReturnType<typeof fakeAi> | null = null;
afterEach(() => {
  llm?.restore();
  llm = null;
});

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "aiph group",
    slug: testSlug("aiph"),
    name: "aiph academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  member = as("coach");
  owner = as("owner");
});

describe("GET /ai/operator/providers (ACA-1389)", () => {
  it("refuses an academy member and an academy owner", async () => {
    for (const who of [member, owner])
      await expect(ai.providerHealthLines({ authData: who })).rejects.toMatchObject({
        code: "permission_denied",
      });
  });

  it("refuses a signed-in caller who is not on the operator roster, even with a second factor", async () => {
    const outsider: AuthData = {
      ...authAs({ tenantID: null, name: "Not an operator" }),
      secondFactor: "totp",
    };
    await expect(ai.providerHealthLines({ authData: outsider })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("refuses an operator without a second factor, and one acting for an academy", async () => {
    const noFactor: AuthData = { ...operator, secondFactor: null };
    await expect(ai.providerHealthLines({ authData: noFactor })).rejects.toMatchObject({
      code: "permission_denied",
    });
    const acting: AuthData = {
      ...operator,
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Op",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: "2099-01-01T00:00:00.000Z",
      },
    };
    await expect(ai.providerHealthLines({ authData: acting })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("gives an operator one row per provider and calls no provider", async () => {
    llm = fakeAi();
    llm.scriptBedrock([{ text: "should not run" }]);
    const res = await ai.providerHealthLines({ authData: operator });
    expect(typeof res.engineOn).toBe("boolean");
    expect(res.providers.map((p) => p.provider).sort()).toEqual([...AI_PROVIDERS].sort());
    expect(new Set(res.providers.map((p) => p.provider)).size).toBe(res.providers.length);
    for (const p of res.providers) {
      expect(p.model, p.provider).toEqual(expect.any(String));
      expect(p.health, p.provider).toEqual(expect.any(String));
      // Only Bedrock has a Region; the Claude API's location is its inference geo.
      if (p.provider !== "bedrock") expect(p.region).toBeNull();
      // Provider, model, status and time only: never a key, a secret's value or provider text.
      expect(Object.keys(p).sort()).toEqual(
        [
          "allowed",
          "checkedAt",
          "configured",
          "health",
          "httpStatus",
          "model",
          "provider",
          "region",
          "status",
        ].sort(),
      );
    }
    // Reading it twice (Ops polls every minute) still sends nothing to any provider.
    await ai.providerHealthLines({ authData: operator });
    llm.assertNothingSent();
    expect(llm.bedrockCalls()).toHaveLength(0);
  });
});
