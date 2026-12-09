import { randomUUID } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { AiUsageRow } from "../../../database/entities/entities";
import { fakeAi } from "../../../__tests__/fake-ai";
import { getOrm } from "../../../database/orm";
import { costMicros, meteredTokens } from "../functions/prices.function";
import { runTierSmoke } from "../actions/tier-smoke.action";
import { athleteDataGateForFile } from "../../../__tests__/test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: off (production's state); these academies chose Bedrock, so it changes no route here.
athleteDataGateForFile(false);

/*
 * The Bedrock model tiers (ACA-2616) through the real endpoints and the REAL Mantle SDK over its
 * fake: the capability → tier map, each tier's model from its flag, the model fallback on a
 * throttle or an outage (recorded on ai_usage with the fallback model), the cost of each row at its
 * own model's price, and the staging smoke check. The pure rules are in routing.test.ts,
 * fallback.test.ts, prices.test.ts, provider-switch.test.ts and @academorix/api model-tiers.test.ts.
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

let orm: Awaited<ReturnType<typeof getOrm>>;
let coach: AuthData;
let tenantId: string;

beforeAll(async () => {
  orm = await getOrm();
  await globalFlag("ai.provider.bedrock", true);
  await globalFlag("ai.provider.default", "bedrock"); // ACA-4070: the platform picks the provider, never an academy
  await globalFlag("ai.routing.smallModel", true);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "tiers group",
    slug: testSlug("aitier"),
    name: "tiers academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  tenantId = t.tenantId;
  const owner = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("owner", t.rootPath)],
  });
  coach = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("coach", t.rootPath)],
  });
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "default",
      monthlyCap: null,
    },
    { authData: owner },
  );
});

afterEach(() => llm.restore());
afterAll(async () => {
  for (const k of [
    "ai.provider.bedrock",
    "ai.provider.default",
    "ai.routing.smallModel",
    "ai.model.deep",
    "ai.model.main",
    "ai.model.fast",
  ])
    await globalFlag(k, null);
});

const gen = (capability: string, prompt = "Plan Tuesday's warm-up") =>
  ai.generate({ capability, system: "You help coaches.", prompt }, { authData: coach });

/** One ai.step frame for a fresh question (the buffered twin: `encore test` can't open the stream). */
const step = (capability: string, question = "Plan Tuesday's warm-up") =>
  ai.stepOnce(
    {
      t: "step",
      capability,
      turnId: randomUUID(),
      step: 1,
      call: JSON.stringify({
        prompt: [
          { role: "system", content: "Answer briefly." },
          { role: "user", content: [{ type: "text", text: question }] },
        ],
      }),
    },
    { authData: coach },
  );

const rowsSince = async (n: number) =>
  (
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.find(AiUsageRow, {}, { orderBy: { createdAt: "asc" } }),
    )
  ).slice(n);
const count = () => withTenant(orm, { tenantID: tenantId }, (em) => em.count(AiUsageRow, {}));

describe("the capability → tier map runs each tier's model (routing on)", () => {
  it("fast, deep and main capabilities reach GLM-4.7 Flash, Kimi K2.5 and GLM-5 in eu-north-1", async () => {
    llm.scriptBedrock([{ text: "A title" }, { text: "A plan" }, { text: "An answer" }]);
    const before = await count();
    expect((await gen("assistant.title")).model).toBe("zai.glm-4.7-flash");
    expect((await gen("coach.brief")).model).toBe("moonshotai.kimi-k2.5");
    const s = await step("assistant.chat");
    expect(s.frames.at(-1)).toMatchObject({ t: "done", model: "zai.glm-5" });
    expect(llm.bedrockCalls().map((c) => [c.modelId, c.region])).toEqual([
      ["zai.glm-4.7-flash", "eu-north-1"],
      ["moonshotai.kimi-k2.5", "eu-north-1"],
      ["zai.glm-5", "eu-north-1"],
    ]);
    const rows = await rowsSince(before);
    expect(rows.map((r) => [r.capability, r.model, r.tier, r.region, r.fallbackFrom])).toEqual([
      ["assistant.title", "zai.glm-4.7-flash", "fast", "eu-north-1", null],
      ["coach.brief", "moonshotai.kimi-k2.5", "deep", "eu-north-1", null],
      ["assistant.chat", "zai.glm-5", "main", "eu-north-1", null],
    ]);
  });

  it("each row costs its own model's price in its Region (the credit caps count it right)", async () => {
    llm.scriptBedrock([
      { text: "one two three four five" },
      { text: "one two three four five" },
      { text: "one two three four five" },
    ]);
    const before = await count();
    await gen("assistant.title", "Summarise this week in five words please");
    await gen("coach.brief", "Summarise this week in five words please");
    await gen("assistant.ask", "Summarise this week in five words please");
    const rows = await rowsSince(before);
    expect(rows.map((r) => r.model)).toEqual([
      "zai.glm-4.7-flash",
      "moonshotai.kimi-k2.5",
      "zai.glm-5",
    ]);
    for (const r of rows) {
      const expected = costMicros(r.model, meteredTokens(r), {
        provider: "bedrock",
        geo: "us",
        at: r.createdAt,
        region: "eu-north-1",
      });
      expect(expected.priced, r.model).toBe(true);
      expect(r.costMicros, r.model).toBe(expected.costMicros);
      expect(r.priceVersion).toBe(expected.priceVersion);
      expect(r.costMicros).toBeGreaterThan(0);
    }
    // Same tokens, different prices: Flash is the cheapest, GLM-5 the dearest.
    expect(rows.map((r) => [r.inputTokens, r.outputTokens])).toEqual(
      rows.map(() => [rows[0]!.inputTokens, rows[0]!.outputTokens]),
    );
    const [flash, kimi, glm] = rows.map((r) => r.costMicros);
    expect(flash).toBeLessThan(kimi!);
    expect(kimi).toBeLessThan(glm!);
  });

  it("routing off: every call runs on the main tier's model", async () => {
    await globalFlag("ai.routing.smallModel", false);
    try {
      llm.scriptBedrock([{ text: "x" }, { text: "y" }]);
      const before = await count();
      expect((await gen("coach.brief")).model).toBe("zai.glm-5");
      expect((await gen("assistant.title")).model).toBe("zai.glm-5");
      expect((await rowsSince(before)).map((r) => r.tier)).toEqual(["main", "main"]);
    } finally {
      await globalFlag("ai.routing.smallModel", true);
    }
  });

  it("an operator's tier flag switches the model on the next call, no deploy", async () => {
    await globalFlag("ai.model.main", "minimax.minimax-m2.5");
    await globalFlag("ai.model.deep", "zai.glm-5");
    try {
      llm.scriptBedrock([{ text: "x" }, { text: "y" }]);
      expect((await gen("assistant.ask")).model).toBe("minimax.minimax-m2.5");
      expect((await gen("coach.brief")).model).toBe("zai.glm-5");
    } finally {
      await globalFlag("ai.model.main", null);
      await globalFlag("ai.model.deep", null);
    }
  });
});

describe("the model fallback on a throttle or an outage (recorded on ai_usage)", () => {
  it("main: a throttled GLM-5 step runs once more on MiniMax M2.5; both rows say what happened", async () => {
    llm.scriptBedrock([{ fail: 429 }, { text: "Start with rondos." }]);
    const before = await count();
    const { frames } = await step("assistant.chat");
    expect(frames.some((f) => f.t === "error")).toBe(false);
    expect(frames.at(-1)).toMatchObject({ t: "done", model: "minimax.minimax-m2.5" });
    expect(llm.bedrockCalls().map((c) => c.modelId)).toEqual(["zai.glm-5", "minimax.minimax-m2.5"]);
    // The same redacted request reached the fallback model.
    expect(JSON.stringify(llm.bedrockCalls()[1]?.body)).toContain("Plan Tuesday's warm-up");
    const rows = await rowsSince(before);
    expect(
      rows.map((r) => [r.outcome, r.model, r.tier, r.region, r.fallbackFrom, r.fallbackTrigger]),
    ).toEqual([
      ["error", "zai.glm-5", "main", "eu-north-1", null, null],
      ["ok", "minimax.minimax-m2.5", "main", "eu-north-1", "zai.glm-5", "throttle"],
    ]);
    expect(rows[0]?.credits).toBe(0);
  });

  it("deep: Kimi K2.5 with a server error moves to GLM-5", async () => {
    llm.scriptBedrock([{ fail: 500 }, { text: "A plan." }]);
    const before = await count();
    const { frames } = await step("coach.brief");
    expect(frames.at(-1)).toMatchObject({ t: "done", model: "zai.glm-5" });
    const ok = (await rowsSince(before)).find((r) => r.outcome === "ok");
    expect(ok).toMatchObject({
      model: "zai.glm-5",
      tier: "deep",
      fallbackFrom: "moonshotai.kimi-k2.5",
      fallbackTrigger: "server_error",
    });
  });

  it("one fallback only: when the fallback fails too, the call fails and nothing else is tried", async () => {
    llm.scriptBedrock([{ fail: 503 }, { fail: 503 }, { text: "should not run" }]);
    const before = await count();
    const { frames } = await step("assistant.chat");
    expect(frames.at(-1)).toMatchObject({ t: "error", code: "unavailable" });
    expect(llm.bedrockCalls()).toHaveLength(2);
    expect((await rowsSince(before)).map((r) => [r.outcome, r.model, r.fallbackTrigger])).toEqual([
      ["error", "zai.glm-5", null],
      ["error", "minimax.minimax-m2.5", "server_error"],
    ]);
  });

  it("fast (ACA-2616 r3): a throttled GLM-4.7 Flash runs once more on MiniMax M2.5", async () => {
    llm.scriptBedrock([{ fail: 429 }, { text: "Week one recap" }]);
    const before = await count();
    const { frames } = await step("assistant.title");
    expect(frames.some((f) => f.t === "error")).toBe(false);
    expect(frames.at(-1)).toMatchObject({ t: "done", model: "minimax.minimax-m2.5" });
    // gpt-oss-20b (no offer, greyed out on Ops) is never tried.
    expect(llm.bedrockCalls().map((c) => c.modelId)).toEqual([
      "zai.glm-4.7-flash",
      "minimax.minimax-m2.5",
    ]);
    const rows = await rowsSince(before);
    expect(
      rows.map((r) => [r.outcome, r.model, r.tier, r.region, r.fallbackFrom, r.fallbackTrigger]),
    ).toEqual([
      ["error", "zai.glm-4.7-flash", "fast", "eu-north-1", null, null],
      ["ok", "minimax.minimax-m2.5", "fast", "eu-north-1", "zai.glm-4.7-flash", "throttle"],
    ]);
  });

  it("a one-shot call (ai.generate) falls back after ONE attempt, as the step path does", async () => {
    // The SDK's own retries would answer a throttle on the same model; the tier's fallback is
    // what the operator configured, so it runs at once (api.ts oneShotRequest).
    llm.scriptBedrock([{ fail: 429 }, { text: "Start with rondos." }]);
    const before = await count();
    expect(await gen("assistant.chat")).toMatchObject({ model: "minimax.minimax-m2.5" });
    expect(llm.bedrockCalls().map((c) => c.modelId)).toEqual(["zai.glm-5", "minimax.minimax-m2.5"]);
    expect(
      (await rowsSince(before)).map((r) => [r.outcome, r.model, r.fallbackFrom, r.fallbackTrigger]),
    ).toEqual([
      ["error", "zai.glm-5", null, null],
      ["ok", "minimax.minimax-m2.5", "zai.glm-5", "throttle"],
    ]);
  });

  it("a one-shot deep call with a server error moves Kimi K2.5 to GLM-5 at once", async () => {
    llm.scriptBedrock([{ fail: 500 }, { text: "A plan." }]);
    expect(await gen("coach.brief")).toMatchObject({ model: "zai.glm-5" });
    expect(llm.bedrockCalls().map((c) => c.modelId)).toEqual(["moonshotai.kimi-k2.5", "zai.glm-5"]);
  });

  it("a one-shot call that fails on its fallback too fails with nothing else tried", async () => {
    llm.scriptBedrock([{ fail: 503 }, { fail: 503 }, { text: "should not run" }]);
    await expect(gen("assistant.chat")).rejects.toMatchObject({ code: "unavailable" });
    expect(llm.bedrockCalls().map((c) => c.modelId)).toEqual(["zai.glm-5", "minimax.minimax-m2.5"]);
  });

  it("a one-shot call is never moved on a request the model rejected (4xx)", async () => {
    llm.scriptBedrock([{ fail: 400 }, { text: "should not run" }]);
    await expect(gen("assistant.chat")).rejects.toMatchObject({ code: "unavailable" });
    expect(llm.bedrockCalls()).toHaveLength(1);
  });

  it("never on a request the model refused or rejected (4xx)", async () => {
    llm.scriptBedrock([{ fail: 400 }, { text: "should not run" }]);
    const { frames } = await step("assistant.chat");
    expect(frames.at(-1)).toMatchObject({ t: "error" });
    expect(llm.bedrockCalls()).toHaveLength(1);
  });
});

describe("the staging smoke check (POST /ai/operator/tier-smoke)", () => {
  it("calls every allow-listed model once through the real Bedrock path; skips one with no offer", async () => {
    llm.scriptBedrock([]);
    const r = await runTierSmoke(
      "eu-north-1",
      {
        deep: "moonshotai.kimi-k2.5",
        main: "zai.glm-5",
        fast: "zai.glm-4.7-flash",
        vision: "moonshotai.kimi-k2.5",
      },
      "us",
    );
    expect(llm.bedrockCalls().map((c) => [c.modelId, c.region])).toEqual([
      ["moonshotai.kimi-k2.5", "eu-north-1"],
      ["zai.glm-5", "eu-north-1"],
      ["minimax.minimax-m2.5", "eu-north-1"],
      ["zai.glm-4.7-flash", "eu-north-1"],
    ]);
    // The probe is a fixed word: no academy data.
    expect(JSON.stringify(llm.bedrockCalls()[0]?.body)).toContain("ping");
    expect(r.models.map((m) => [m.model, m.status, m.reason])).toEqual([
      ["moonshotai.kimi-k2.5", "pass", null],
      ["zai.glm-5", "pass", null],
      ["minimax.minimax-m2.5", "pass", null],
      ["zai.glm-4.7-flash", "pass", null],
      ["openai.gpt-oss-20b", "skipped", "not_offered"],
    ]);
    expect(r.models.find((m) => m.model === "zai.glm-5")).toMatchObject({
      tiers: ["deep", "main"],
      inEffectFor: ["main"],
    });
    // Kimi K2.5 is on the vision tier too; its probe is the same text-only "ping".
    expect(r.models.find((m) => m.model === "moonshotai.kimi-k2.5")).toMatchObject({
      tiers: ["deep", "main", "vision"],
      inEffectFor: ["deep", "vision"],
    });
    expect(r.tiers).toEqual([
      { tier: "deep", model: "moonshotai.kimi-k2.5", fallback: "zai.glm-5" },
      { tier: "main", model: "zai.glm-5", fallback: "minimax.minimax-m2.5" },
      { tier: "fast", model: "zai.glm-4.7-flash", fallback: "minimax.minimax-m2.5" },
      // The vision tier's fallback is GLM-5 answering without the image.
      { tier: "vision", model: "moonshotai.kimi-k2.5", fallback: "zai.glm-5" },
    ]);
    expect(r.pass).toBe(true);
  });

  it("reports a model the account can't use as a fail and the run as not passing", async () => {
    llm.scriptBedrock([{ text: "ok" }, { text: "ok" }, { fail: 403 }, { text: "ok" }]);
    const r = await runTierSmoke(
      "eu-north-1",
      {
        deep: "moonshotai.kimi-k2.5",
        main: "zai.glm-5",
        fast: "zai.glm-4.7-flash",
        vision: "moonshotai.kimi-k2.5",
      },
      "us",
    );
    expect(r.models.find((m) => m.model === "minimax.minimax-m2.5")).toMatchObject({
      status: "fail",
      reason: "not_callable",
      httpStatus: 403,
      errorType: "AccessDeniedException",
    });
    // MiniMax is the main tier's fallback, so the run does not pass.
    expect(r.pass).toBe(false);
  });

  it("is for platform operators with a second factor only", async () => {
    const code = (p: Promise<unknown>) =>
      p.then(
        () => "ok",
        (e: { code?: string }) => e.code ?? "unknown",
      );
    expect(await code(ai.tierSmoke({ authData: coach }))).toBe("permission_denied");
    const noFactor: AuthData = { ...operator, secondFactor: null };
    expect(await code(ai.tierSmoke({ authData: noFactor }))).toBe("permission_denied");
    llm.scriptBedrock([]);
    const r = await ai.tierSmoke({ authData: operator });
    expect(r.region).toBe("eu-north-1");
    expect(r.models).toHaveLength(5);
  });
});
