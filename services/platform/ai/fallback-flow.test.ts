import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { AI_REFUSED } from "./provider-status";
import { PROVIDER_FAILED } from "./api";
import { AiUsageRow } from "./entities";
import { fakeAi } from "./fake-ai";
import { getOrm } from "./orm";

/*
 * The engine's provider fallback (AI-D9, ACA-1388) through the real endpoint: a call whose
 * provider is overloaded runs once more on the other provider (Bedrock here, the REAL Mantle SDK
 * over its fake), metered as two rows; never for an academy that chose its provider, never on a
 * rate limit or a refusal, never while Bedrock is off. The pure rules are in fallback.test.ts.
 */

// Bedrock is used only under a notice that names it (as in bedrock.test.ts).
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-13.1",
}));

const llm = fakeAi();
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const globalFlag = (key: string, value: boolean | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

async function academy(slug: string, provider: "default" | "anthropic") {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${slug} group`,
    slug: testSlug(slug),
    name: `${slug} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("owner", t.rootPath)],
  });
  const coach = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("coach", t.rootPath)],
  });
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider,
      monthlyCap: null,
    },
    { authData: owner },
  );
  return { tenantId: t.tenantId, coach };
}

const gen = (a: AuthData) =>
  ai.generate(
    { capability: "coach.brief", system: "You help coaches.", prompt: "Plan Tuesday's warm-up" },
    { authData: a },
  );

let orm: Awaited<ReturnType<typeof getOrm>>;
const usage = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(AiUsageRow, {}, { orderBy: { createdAt: "asc" } }),
  );

let D: { tenantId: string; coach: AuthData }; // follows the platform default (the Claude API)
let A: { tenantId: string; coach: AuthData }; // chose the Claude API itself

beforeAll(async () => {
  orm = await getOrm();
  await globalFlag("ai.provider.bedrock", true);
  await globalFlag("ai.provider.default", "anthropic");
  D = await academy("aifbd", "default");
  A = await academy("aifba", "anthropic");
});

afterEach(() => llm.restore());
afterAll(async () => {
  for (const k of ["ai.provider.bedrock", "ai.provider.default"]) await globalFlag(k, null);
});

describe("provider fallback (AI-D9)", () => {
  it("runs an overloaded call once more on the other provider, metering both attempts", async () => {
    llm.scriptBedrock([{ text: "Start with rondos." }]);
    llm.failNext(529);
    const before = (await usage(D.tenantId)).length;
    const r = await gen(D.coach);
    expect(r).toMatchObject({
      provider: "bedrock",
      model: "zai.glm-5",
      text: "Start with rondos.",
    });
    expect(llm.bedrockCalls()).toHaveLength(1);
    // The same redacted request reached Bedrock.
    expect(JSON.stringify(llm.bedrockCalls()[0]?.body)).toContain("Plan Tuesday's warm-up");
    const rows = (await usage(D.tenantId)).slice(before);
    expect(rows.map((x) => x.outcome).sort()).toEqual(["error", "ok"]);
    const ok = rows.find((x) => x.outcome === "ok");
    expect(ok).toMatchObject({ provider: "bedrock", region: "eu-north-1", id: r.id });
    expect(rows.find((x) => x.outcome === "error")?.credits).toBe(0);
  });

  it("never moves the call of an academy that chose its provider", async () => {
    llm.scriptBedrock([]);
    llm.failNext(529);
    const err = await gen(A.coach).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "unavailable", message: PROVIDER_FAILED });
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("never falls back on a rate limit, a rejected key or a refusal", async () => {
    llm.scriptBedrock([]);
    llm.failNext(429);
    expect(await gen(D.coach).catch((e: unknown) => e)).toMatchObject({ code: "unavailable" });
    llm.failNext(401);
    expect(await gen(D.coach).catch((e: unknown) => e)).toMatchObject({
      code: "failed_precondition",
    });
    llm.refuseNext();
    expect(await gen(D.coach).catch((e: unknown) => e)).toMatchObject({
      code: "failed_precondition",
      message: AI_REFUSED,
    });
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("has nowhere to go while Bedrock is off", async () => {
    await globalFlag("ai.provider.bedrock", false);
    try {
      llm.scriptBedrock([]);
      llm.failNext(503);
      const err = await gen(D.coach).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: "unavailable", message: PROVIDER_FAILED });
      expect(llm.bedrockCalls()).toHaveLength(0);
    } finally {
      await globalFlag("ai.provider.bedrock", true);
    }
  });
});
