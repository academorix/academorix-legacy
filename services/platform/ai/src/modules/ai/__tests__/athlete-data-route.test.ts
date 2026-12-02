import { randomUUID } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { AiUsageRow } from "../../../database/entities/entities";
import { fakeAi } from "../../../__tests__/fake-ai";
import { getOrm } from "../../../database/orm";
import { ATHLETE_DATA_REFUSED } from "../../provider/functions/provider-policy.function";

/*
 * ACA-2892 through the real endpoints (CTO, 30 Nov 2026; Anthropic declined zero data retention):
 * a call that carries athlete data never runs on the Claude API because Amazon Bedrock is off. It
 * is refused before anything is spent or sent, unless the academy chose the Claude API itself in
 * Settings → AI; a call without athlete data keeps the Claude API while Bedrock is off; and with
 * Bedrock allowed and `ai.provider.default` unset, an academy on "Platform default" runs on
 * Bedrock. Fix round (CTO, 30 Nov): with Bedrock allowed, neither the Ops platform default nor a
 * per-capability override set to the Claude API sends an athlete-data call there; it runs on
 * Bedrock, unless the academy chose the Claude API itself. ACA-2554 gate (CTO, 2 Dec 2026): the
 * operator gate `ai.provider.anthropicAthleteData` is the master over that choice: while it is off
 * (production), the academy that chose the Claude API has its athlete data run on Bedrock or
 * refused too (on in development and here by default, so the cases above keep the choice; the last
 * block switches it off). The pure rules are in provider-policy.test.ts and fallback.test.ts.
 */

// Bedrock is used only under a notice that names it (as in bedrock.test.ts).
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-13.1",
}));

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

interface Academy {
  tenantId: string;
  owner: AuthData;
  coach: AuthData;
}

async function academy(slug: string, provider: "default" | "anthropic"): Promise<Academy> {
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
  return { tenantId: t.tenantId, owner, coach };
}

const gen = (a: AuthData, capability = "coach.brief") =>
  ai.generate(
    { capability, system: "You help coaches.", prompt: "Plan Tuesday's warm-up for Sami" },
    { authData: a },
  );

/** One ai.step frame for a fresh question (the buffered twin: `encore test` can't open the stream). */
const stepOf = (a: AuthData) =>
  ai.stepOnce(
    {
      t: "step",
      capability: "assistant.chat",
      turnId: randomUUID(),
      step: 1,
      call: JSON.stringify({
        prompt: [
          { role: "system", content: "Answer briefly." },
          { role: "user", content: [{ type: "text", text: "How did Sami do this week?" }] },
        ],
      }),
    },
    { authData: a },
  );

let orm: Awaited<ReturnType<typeof getOrm>>;
const usageCount = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) => em.count(AiUsageRow, {}));

let D: Academy; // follows the platform default
let A: Academy; // chose the Claude API itself

beforeAll(async () => {
  orm = await getOrm();
  // Bedrock off (its default): the case ACA-2892 is about.
  await globalFlag("ai.provider.bedrock", false);
  await globalFlag("ai.provider.default", null);
  D = await academy("aiz2d", "default");
  A = await academy("aiz2a", "anthropic");
});

beforeEach(() => {
  llm = fakeAi();
});
afterEach(() => llm.restore());
afterAll(async () => {
  for (const k of [
    "ai.provider.bedrock",
    "ai.provider.default",
    "ai.provider.byCapability",
    "ai.provider.anthropicAthleteData",
  ])
    await globalFlag(k, null);
});

describe("Bedrock off: athlete data never goes to the Claude API on its own (ACA-2892)", () => {
  it("refuses an athlete-data call of an academy on the platform default: nothing spent or sent", async () => {
    llm.scriptBedrock([{ text: "should not run" }]);
    const before = await usageCount(D.tenantId);
    await expect(gen(D.coach)).rejects.toMatchObject({
      code: "failed_precondition",
      message: ATHLETE_DATA_REFUSED,
    });
    llm.assertSentCount(0);
    expect(llm.bedrockCalls()).toHaveLength(0);
    expect(await usageCount(D.tenantId)).toBe(before);
  });

  it("refuses the agent step too, with the same sentence", async () => {
    llm.scriptSteps([{ text: "should not run" }]);
    const { frames } = await stepOf(D.coach);
    expect(frames.at(-1)).toMatchObject({
      t: "error",
      code: "failed_precondition",
      message: ATHLETE_DATA_REFUSED,
    });
    expect(llm.stepCalls()).toHaveLength(0);
  });

  it("refuses a capability the engine does not know as athlete data (fails closed)", async () => {
    await expect(gen(D.coach, "zz.not-listed")).rejects.toMatchObject({
      code: "failed_precondition",
      message: ATHLETE_DATA_REFUSED,
    });
    llm.assertSentCount(0);
  });

  it("runs the call of an academy that chose the Claude API itself (Settings → AI)", async () => {
    // The Claude API path: the fake engine under test answers (as "test"), never Bedrock.
    llm.scriptBedrock([{ text: "should not run" }]);
    const r = await gen(A.coach);
    expect(r.provider).not.toBe("bedrock");
    llm.assertSentCount(1);
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("keeps a call without athlete data on the Claude API, as before", async () => {
    llm.scriptBedrock([{ text: "should not run" }]);
    const r = await gen(D.coach, "onboarding.structure");
    expect(r.provider).not.toBe("bedrock");
    llm.assertSentCount(1);
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("Settings → AI still shows the provider a call without athlete data runs on", async () => {
    const s = await ai.aiSettings({ authData: D.owner });
    expect(s.provider).toBe("anthropic");
  });
});

describe("Bedrock allowed: the platform default is Bedrock (ACA-2892)", () => {
  it("an academy on 'Platform default' runs its athlete-data call on Bedrock with no flag set", async () => {
    await globalFlag("ai.provider.bedrock", true);
    await globalFlag("ai.provider.default", null);
    try {
      llm.scriptBedrock([{ text: "Start with rondos." }]);
      const r = await gen(D.coach);
      expect(r.provider).toBe("bedrock");
      expect(llm.bedrockCalls()).toHaveLength(1);
      expect((await ai.aiSettings({ authData: D.owner })).defaultProvider).toBe("bedrock");
    } finally {
      await globalFlag("ai.provider.bedrock", false);
    }
  });
});

describe("Bedrock allowed: an operator's Claude API route never takes athlete data (ACA-2892 fix round)", () => {
  beforeAll(async () => {
    await globalFlag("ai.provider.bedrock", true);
  });
  afterAll(async () => {
    for (const k of ["ai.provider.default", "ai.provider.byCapability"]) await globalFlag(k, null);
    await globalFlag("ai.provider.bedrock", false);
  });

  it("the Ops platform default on the Claude API: the athlete-data call runs on Bedrock", async () => {
    await globalFlag("ai.provider.default", "anthropic");
    llm.scriptBedrock([{ text: "Start with rondos." }]);
    const r = await gen(D.coach);
    expect(r.provider).toBe("bedrock");
    expect(llm.bedrockCalls()).toHaveLength(1);
    // Nothing reached the Claude API.
    llm.assertSentCount(0);
    // Settings shows where the academy's calls run, and lists what follows the Claude API.
    const s = await ai.aiSettings({ authData: D.owner });
    expect(s.provider).toBe("bedrock");
    expect(s.defaultProvider).toBe("anthropic");
    expect(s.capabilityProviders).toContainEqual({
      capability: "onboarding.structure",
      provider: "anthropic",
    });
    expect(s.capabilityProviders).not.toContainEqual({
      capability: "coach.brief",
      provider: "anthropic",
    });
  });

  it("the Ops platform default on the Claude API still takes a call without athlete data", async () => {
    await globalFlag("ai.provider.default", "anthropic");
    llm.scriptBedrock([{ text: "should not run" }]);
    const r = await gen(D.coach, "onboarding.structure");
    expect(r.provider).not.toBe("bedrock");
    llm.assertSentCount(1);
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("a per-capability override to the Claude API: the athlete-data call runs on Bedrock", async () => {
    await globalFlag("ai.provider.default", "bedrock");
    await globalFlag("ai.provider.byCapability", '{"coach.brief":"anthropic"}');
    llm.scriptBedrock([{ text: "Start with rondos." }]);
    const r = await gen(D.coach);
    expect(r.provider).toBe("bedrock");
    expect(llm.bedrockCalls()).toHaveLength(1);
    llm.assertSentCount(0);
    expect(
      (await ai.providerFeatures({ capability: "coach.brief" }, { authData: D.coach })).provider,
    ).toBe("bedrock");
  });

  it("the agent step follows the same rule under an override", async () => {
    await globalFlag("ai.provider.byCapability", '{"assistant.chat":"anthropic"}');
    llm.scriptBedrock([{ text: "Sami trained twice." }]);
    llm.scriptSteps([{ text: "should not run" }]);
    const { frames } = await stepOf(D.coach);
    expect(frames.at(-1)).not.toMatchObject({ t: "error" });
    expect(llm.stepCalls()).toHaveLength(0);
    expect(llm.bedrockCalls()).toHaveLength(1);
  });

  it("the academy that chose the Claude API keeps it, whatever Ops says", async () => {
    await globalFlag("ai.provider.default", "anthropic");
    await globalFlag("ai.provider.byCapability", '{"coach.brief":"anthropic"}');
    llm.scriptBedrock([{ text: "should not run" }]);
    const r = await gen(A.coach);
    expect(r.provider).not.toBe("bedrock");
    llm.assertSentCount(1);
    expect(llm.bedrockCalls()).toHaveLength(0);
  });
});

describe("the athlete-data gate is the master over the academy's Claude API choice (ACA-2554, CTO 2 Dec 2026)", () => {
  beforeAll(async () => {
    await globalFlag("ai.provider.anthropicAthleteData", false);
  });
  afterAll(async () => {
    for (const k of ["ai.provider.anthropicAthleteData", "ai.provider.default"])
      await globalFlag(k, null);
    await globalFlag("ai.provider.bedrock", false);
  });

  it("gate off, Bedrock off: the academy that chose the Claude API is refused, nothing spent or sent", async () => {
    await globalFlag("ai.provider.bedrock", false);
    llm.scriptBedrock([{ text: "should not run" }]);
    const before = await usageCount(A.tenantId);
    await expect(gen(A.coach)).rejects.toMatchObject({
      code: "failed_precondition",
      message: ATHLETE_DATA_REFUSED,
    });
    llm.assertSentCount(0);
    expect(llm.bedrockCalls()).toHaveLength(0);
    expect(await usageCount(A.tenantId)).toBe(before);
  });

  it("gate off, Bedrock allowed: the academy that chose the Claude API runs athlete data on Bedrock", async () => {
    await globalFlag("ai.provider.bedrock", true);
    await globalFlag("ai.provider.default", "anthropic");
    llm.scriptBedrock([{ text: "Start with rondos." }]);
    const r = await gen(A.coach);
    expect(r.provider).toBe("bedrock");
    expect(llm.bedrockCalls()).toHaveLength(1);
    // Nothing reached the Claude API.
    llm.assertSentCount(0);
  });

  it("gate off: the academy's Claude API choice still steers a call without athlete data", async () => {
    await globalFlag("ai.provider.bedrock", true);
    await globalFlag("ai.provider.default", "bedrock");
    llm.scriptBedrock([{ text: "should not run" }]);
    const r = await gen(A.coach, "onboarding.structure");
    expect(r.provider).not.toBe("bedrock");
    llm.assertSentCount(1);
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("gate on: the academy that chose the Claude API runs athlete data there", async () => {
    await globalFlag("ai.provider.anthropicAthleteData", true);
    try {
      await globalFlag("ai.provider.bedrock", true);
      llm.scriptBedrock([{ text: "should not run" }]);
      const r = await gen(A.coach);
      expect(r.provider).not.toBe("bedrock");
      llm.assertSentCount(1);
      expect(llm.bedrockCalls()).toHaveLength(0);
    } finally {
      await globalFlag("ai.provider.anthropicAthleteData", false);
    }
  });
});
