import { randomUUID } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { AI_REFUSED } from "../modules/provider/functions/provider-status.function";
import { PROVIDER_FAILED } from "../modules/ai/actions/api.action";
import { AiUsageRow } from "../database/entities/entities";
import { athleteDataGateForFile, setAthleteDataGate } from "./test-fixtures";
import { fakeAi } from "./fake-ai";
import { getOrm } from "../database/orm";
import { ATHLETE_DATA_REFUSED } from "../modules/provider/functions/provider-policy.function";

/*
 * The engine's provider fallback (AI-D9, ACA-1388) through the real endpoint: a call whose
 * provider is overloaded runs once more on the other provider (Bedrock here, the REAL Mantle SDK
 * over its fake), metered as two rows; never for an academy that chose its provider, never on a
 * rate limit or a refusal, never while Bedrock is off. While Bedrock is off an athlete-data call
 * of an academy on the platform default is refused before any provider (ACA-2892,
 * athlete-data-route.test.ts). The pure rules are in fallback.test.ts.
 *
 * Which calls cross providers here (ACA-2912): since the ACA-2892 fix round an operator's Claude
 * API route (`ai.provider.default` = "anthropic", set below) never takes a call that carries
 * athlete data: such a call of an academy on the platform default runs on Bedrock from the start
 * (provider-policy.ts `athlete_data_bedrock`), and a Bedrock failure never moves it to the Claude
 * API (fallback.ts). So the cross-provider cases use capabilities without athlete data
 * (`NO_ATHLETE_DATA_CAPABILITIES`, same Bedrock tier as before: deep for the one-shot call, main
 * for the agent step), which still follow the operator's Claude API route and fail there first.
 * The rules asserted are unchanged. ACA-2554 gate (CTO, 2 Dec 2026): while
 * `ai.provider.anthropicAthleteData` is off, an athlete-data call never reaches the Claude API, not
 * even for the academy that chose it and not as a fallback (last block). ACA-2554 g2 (CTO, 2 Dec
 * 2026): the gate is set explicitly, never the environment's default: on for the file (the
 * academy that chose the Claude API keeps it, the cases above), off in the last block.
 */

// Bedrock is used only under a notice that names it (as in bedrock.test.ts).
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-13.1",
}));

// A fresh fake per test: restore() takes the engine override away, so one made at module scope
// would answer only the first test and leave the rest to the default echo engine.
let llm: ReturnType<typeof fakeAi>;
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

/**
 * Capabilities without athlete data (provider-policy.ts `NO_ATHLETE_DATA_CAPABILITIES`): they
 * follow the operator's Claude API route, so a failure there is what the fallback acts on. Same
 * Bedrock tiers as the athlete-data ones they stand in for (routing.ts `TIER_MAP`): coach.brief and
 * onboarding.structure are deep, assistant.chat and onboarding.guide are main.
 */
const NO_ATHLETE_ONE_SHOT = "onboarding.structure";
const NO_ATHLETE_STEP = "onboarding.guide";

const gen = (a: AuthData, capability = "coach.brief") =>
  ai.generate(
    { capability, system: "You help coaches.", prompt: "Plan Tuesday's warm-up" },
    { authData: a },
  );

let orm: Awaited<ReturnType<typeof getOrm>>;
const usage = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(AiUsageRow, {}, { orderBy: { createdAt: "asc" } }),
  );

// The ACA-2554 gate, explicitly on for this file (the last block switches it off).
athleteDataGateForFile(true);

let D: { tenantId: string; coach: AuthData }; // follows the platform default (the Claude API)
let A: { tenantId: string; coach: AuthData }; // chose the Claude API itself

beforeAll(async () => {
  orm = await getOrm();
  await globalFlag("ai.provider.bedrock", true);
  await globalFlag("ai.provider.default", "anthropic");
  D = await academy("aifbd", "default");
  A = await academy("aifba", "default"); // ACA-4070: no academy chooses a provider; A follows the platform
});

beforeEach(() => {
  llm = fakeAi();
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
    const r = await gen(D.coach, NO_ATHLETE_ONE_SHOT);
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
    const before = (await usage(A.tenantId)).length;
    const err = await gen(A.coach).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "unavailable", message: PROVIDER_FAILED });
    expect(llm.bedrockCalls()).toHaveLength(0);
    // The scripted failure was what answered: one error row, no answer from anywhere. Rule:
    // 9e82e39b06 "feat(ai): provider fallback in the engine on timeout, overload or server error
    // (ACA-1388, AI-D9)".
    expect((await usage(A.tenantId)).slice(before).map((x) => x.outcome)).toEqual(["error"]);
  });

  it("never falls back on a rate limit, a rejected key or a refusal", async () => {
    llm.scriptBedrock([]);
    const before = (await usage(D.tenantId)).length;
    llm.failNext(429);
    expect(await gen(D.coach, NO_ATHLETE_ONE_SHOT).catch((e: unknown) => e)).toMatchObject({
      code: "unavailable",
    });
    llm.failNext(401);
    expect(await gen(D.coach, NO_ATHLETE_ONE_SHOT).catch((e: unknown) => e)).toMatchObject({
      code: "failed_precondition",
    });
    llm.refuseNext();
    expect(await gen(D.coach, NO_ATHLETE_ONE_SHOT).catch((e: unknown) => e)).toMatchObject({
      code: "failed_precondition",
      message: AI_REFUSED,
    });
    expect(llm.bedrockCalls()).toHaveLength(0);
    // Every one of the three was answered by its scripted failure, never by a model.
    expect((await usage(D.tenantId)).slice(before).map((x) => x.outcome)).not.toContain("ok");
  });

  it("has nowhere to go while Bedrock is off", async () => {
    await globalFlag("ai.provider.bedrock", false);
    try {
      llm.scriptBedrock([]);
      llm.failNext(503);
      // The academy that chose the Claude API runs there; its failure is final.
      const before = (await usage(A.tenantId)).length;
      const err = await gen(A.coach).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: "unavailable", message: PROVIDER_FAILED });
      expect(llm.bedrockCalls()).toHaveLength(0);
      expect((await usage(A.tenantId)).slice(before).map((x) => x.outcome)).toEqual(["error"]);
      // An academy on the platform default: its coach brief (athlete data) is refused before any
      // provider is called (ACA-2892), so nothing is metered.
      const beforeD = (await usage(D.tenantId)).length;
      expect(await gen(D.coach).catch((e: unknown) => e)).toMatchObject({
        code: "failed_precondition",
        message: ATHLETE_DATA_REFUSED,
      });
      expect((await usage(D.tenantId)).length).toBe(beforeD);
    } finally {
      await globalFlag("ai.provider.bedrock", true);
    }
  });

  it("never crosses providers while the operator's cross-provider switch is off (ACA-2616 r3)", async () => {
    // On by default (the first test above moved the call); off, the overload is final.
    await globalFlag("ai.fallback.crossProvider", false);
    try {
      llm.scriptBedrock([{ text: "should not run" }]);
      llm.failNext(529);
      const before = (await usage(D.tenantId)).length;
      const err = await gen(D.coach, NO_ATHLETE_ONE_SHOT).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: "unavailable", message: PROVIDER_FAILED });
      expect(llm.bedrockCalls()).toHaveLength(0);
      expect((await usage(D.tenantId)).slice(before).map((x) => x.outcome)).toEqual(["error"]);
    } finally {
      await globalFlag("ai.fallback.crossProvider", null);
    }
    // Back on: the same failure moves to Bedrock again.
    llm.scriptBedrock([{ text: "Start with rondos." }]);
    llm.failNext(529);
    expect(await gen(D.coach, NO_ATHLETE_ONE_SHOT)).toMatchObject({
      provider: "bedrock",
      model: "zai.glm-5",
    });
  });
});

/** One ai.step frame for a fresh question (the buffered twin: `encore test` can't open the stream). */
const stepOf = (
  a: AuthData,
  turnId: string,
  step: number,
  question: string,
  capability = "assistant.chat",
) =>
  ai.stepOnce(
    {
      t: "step",
      capability,
      turnId,
      step,
      call: JSON.stringify({
        prompt: [
          { role: "system", content: "Answer briefly." },
          { role: "user", content: [{ type: "text", text: question }] },
        ],
      }),
    },
    { authData: a },
  );

const partsOf = (frames: readonly { t: string; part?: string }[]) =>
  frames.filter((f) => f.t === "part").map((f) => JSON.parse(f.part ?? "{}") as { type: string });

describe("provider fallback in the agent step (AI-D9, ai.step)", () => {
  it("an overloaded step runs once more on the other provider; the product sees one answer", async () => {
    llm.scriptBedrock([{ text: "Start with rondos." }]);
    llm.scriptSteps([{ fail: 529 }]);
    const turnId = randomUUID();
    const before = (await usage(D.tenantId)).length;
    const { frames } = await stepOf(D.coach, turnId, 1, "Plan Tuesday's warm-up", NO_ATHLETE_STEP);
    expect(frames.some((f) => f.t === "error")).toBe(false);
    expect(frames.at(-1)).toMatchObject({ t: "done", model: "zai.glm-5" });
    const parts = partsOf(frames);
    // The failed attempt sent nothing: one stream opening, the fallback's.
    expect(parts.filter((x) => x.type === "stream-start")).toHaveLength(1);
    expect(JSON.stringify(parts)).toContain("Start with rondos.");
    expect(llm.bedrockCalls()).toHaveLength(1);
    expect(JSON.stringify(llm.bedrockCalls()[0]?.body)).toContain("Plan Tuesday's warm-up");
    const rows = (await usage(D.tenantId)).slice(before);
    expect(rows.map((x) => x.outcome).sort()).toEqual(["error", "ok"]);
    expect(rows.find((x) => x.outcome === "ok")).toMatchObject({
      provider: "bedrock",
      region: "eu-north-1",
    });
    expect(rows.find((x) => x.outcome === "error")?.credits).toBe(0);
    // Both rows are step 1, so the question's next step is still admitted in order.
    const next = await stepOf(D.coach, turnId, 2, "And the cool-down?", NO_ATHLETE_STEP);
    expect(next.frames.at(-1)).toMatchObject({ t: "done" });
  });

  it("never moves the step of an academy that chose its provider", async () => {
    llm.scriptBedrock([]);
    llm.scriptSteps([{ fail: 529 }]);
    const { frames } = await stepOf(A.coach, randomUUID(), 1, "Plan Tuesday's warm-up");
    expect(frames.at(-1)).toMatchObject({
      t: "error",
      code: "unavailable",
      message: PROVIDER_FAILED,
    });
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("never falls back on a rate limit", async () => {
    llm.scriptBedrock([]);
    llm.scriptSteps([{ fail: 429 }]);
    const { frames } = await stepOf(
      D.coach,
      randomUUID(),
      1,
      "Plan Tuesday's warm-up",
      NO_ATHLETE_STEP,
    );
    expect(frames.at(-1)).toMatchObject({ t: "error", code: "unavailable" });
    expect(llm.bedrockCalls()).toHaveLength(0);
  });
});

describe("no athlete-data call reaches the Claude API while the gate is off (ACA-2554, CTO 2 Dec 2026)", () => {
  beforeAll(async () => {
    await setAthleteDataGate(false);
  });
  afterAll(async () => {
    await setAthleteDataGate(true); // back to the file's explicit state
  });

  it("the academy that chose the Claude API: its athlete-data call runs on Bedrock and a Bedrock failure is final", async () => {
    llm.scriptBedrock([{ fail: 503 }, { fail: 503 }, { fail: 503 }, { text: "should not run" }]);
    llm.scriptSteps([{ text: "should not run" }]);
    const before = (await usage(A.tenantId)).length;
    const err = await gen(A.coach).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "unavailable" });
    // It ran on Bedrock, and nothing reached the Anthropic client: no retry, no fallback there.
    expect(llm.bedrockCalls().length).toBeGreaterThan(0);
    llm.assertSentCount(0);
    expect(llm.stepCalls()).toHaveLength(0);
    const rows = (await usage(A.tenantId)).slice(before);
    expect(rows.map((x) => x.outcome)).not.toContain("ok");
    expect(rows.every((x) => x.provider === "bedrock")).toBe(true);
  });

  it("the academy on the platform default: the same, an overloaded Bedrock never moves to the Claude API", async () => {
    llm.scriptBedrock([{ fail: 529 }, { fail: 529 }, { fail: 529 }]);
    const err = await gen(D.coach).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "unavailable" });
    llm.assertSentCount(0);
  });
});
