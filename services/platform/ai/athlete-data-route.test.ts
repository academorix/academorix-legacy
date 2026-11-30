import { randomUUID } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { AiUsageRow } from "./entities";
import { fakeAi } from "./fake-ai";
import { getOrm } from "./orm";
import { ATHLETE_DATA_REFUSED } from "./provider-policy";

/*
 * ACA-2892 through the real endpoints (CTO, 30 Nov 2026; Anthropic declined zero data retention):
 * a call that carries athlete data never runs on the Claude API because Amazon Bedrock is off. It
 * is refused before anything is spent or sent, unless the academy chose the Claude API itself in
 * Settings → AI; a call without athlete data keeps the Claude API while Bedrock is off; and with
 * Bedrock allowed and `ai.provider.default` unset, an academy on "Platform default" runs on
 * Bedrock. The pure rules are in provider-policy.test.ts and fallback.test.ts.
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
  for (const k of ["ai.provider.bedrock", "ai.provider.default"]) await globalFlag(k, null);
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
