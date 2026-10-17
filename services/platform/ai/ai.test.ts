import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { AI_CAP_REACHED, AI_OFF, callsByCapability } from "./api";
import { FAKE_PREFIX } from "./engine";
import { AiUsageRow } from "./entities";
import { getOrm } from "./orm";

/*
 * The engine (api.ts): off until an admin turns it on, settings need settings.tenant.edit,
 * redaction before the (fake, test-only) provider, metering + the monthly cap, and tenant
 * isolation — another academy sees none of it; RLS fails closed.
 */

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
  });
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  return { ...t, owner: as("owner"), coach: as("coach") };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

const gen = (who: AuthData, prompt = "Summarise the week") =>
  ai.generate({ capability: "coach.brief", system: "Be brief.", prompt }, { authData: who });
const set = (
  who: AuthData,
  over: Partial<{ enabled: boolean; provider: string; monthlyCap: number | null }> = {},
) =>
  ai.updateAiSettings(
    { idempotencyKey: idem(), enabled: true, provider: "bedrock", monthlyCap: null, ...over },
    { authData: who },
  );

beforeAll(async () => {
  A = await academy("aien");
  B = await academy("aienb");
});

describe("ai engine", () => {
  it("is off by default: generate is refused with a stable message", async () => {
    const s = await ai.aiSettings({ authData: A.owner });
    expect(s).toMatchObject({ enabled: false, canManage: true, provider: "bedrock" });
    expect(s.providers.map((p) => [p.id, p.secretName])).toEqual([
      ["bedrock", "BedrockApiKey"],
      ["anthropic", "AnthropicApiKey"],
    ]);
    await expect(gen(A.coach)).rejects.toMatchObject({
      code: "failed_precondition",
      message: AI_OFF,
    });
  });

  it("only settings.tenant.edit may change the settings; values are validated", async () => {
    await expect(set(A.coach)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(set(A.owner, { provider: "openai" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(set(A.owner, { monthlyCap: -1 })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    const coachView = await ai.aiSettings({ authData: A.coach });
    expect(coachView).toMatchObject({
      enabled: false,
      canManage: false,
      usage: null,
      providers: [],
    });
  });

  it("once on: redacts before the provider, labels the output, meters the call", async () => {
    expect((await set(A.owner)).enabled).toBe(true);
    const r = await gen(A.coach, "Call Mona on +971 50 111 2222 or mona@example.com about U10");
    expect(r.aiGenerated).toBe(true);
    expect(r.redactions).toBe(2);
    expect(r.text).toBe(`${FAKE_PREFIX}Call Mona on [number] or [email] about U10`);
    expect(r.id).toMatch(/^aic_/);
    const s = await ai.aiSettings({ authData: A.owner });
    expect(s.usage?.calls).toBe(1);
    expect(s.usage?.byCapability).toEqual([{ capability: "coach.brief", calls: 1 }]);
  });

  it("validates the request", async () => {
    await expect(
      ai.generate({ capability: "Bad Cap", system: "", prompt: "x" }, { authData: A.coach }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      ai.generate({ capability: "coach.brief", system: "", prompt: " " }, { authData: A.coach }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("stops at the academy's monthly cap", async () => {
    await set(A.owner, { monthlyCap: 1 });
    await expect(gen(A.coach)).rejects.toMatchObject({
      code: "resource_exhausted",
      message: AI_CAP_REACHED,
    });
    await set(A.owner, { monthlyCap: null });
    await expect(gen(A.coach)).resolves.toMatchObject({ aiGenerated: true });
  });
});

describe("callsByCapability", () => {
  it("counts per capability, most used first, ties by name", () => {
    const rows = ["b", "a", "c", "c", "a", "c"].map((capability) => ({ capability }));
    expect(callsByCapability(rows)).toEqual([
      { capability: "c", calls: 3 },
      { capability: "a", calls: 2 },
      { capability: "b", calls: 1 },
    ]);
    expect(callsByCapability([])).toEqual([]);
  });
});

describe("isolation", () => {
  it("another academy has its own switch and sees none of A's usage", async () => {
    const other = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    const s = await ai.aiSettings({ authData: other });
    expect(s.enabled).toBe(false);
    expect(s.usage?.calls).toBe(0);
    await expect(gen(other)).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("RLS fails closed: without the tenant set, no rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM ai_usage");
    expect(rows[0]!.n).toBe("0");
    const mine = await withTenant(orm, { tenantID: A.tenantId }, (em) => em.count(AiUsageRow, {}));
    expect(mine).toBeGreaterThan(0);
  });
});
