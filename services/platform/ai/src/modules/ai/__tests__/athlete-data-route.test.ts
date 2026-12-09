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
import { setAthleteDataGate } from "../../../__tests__/test-fixtures";
import {
  flagEnvForTest,
  flagStoreUnreachableForTest,
} from "../../../../../config/src/modules/flags/services/store.service";
import { ATHLETE_DATA_REFUSED } from "../../provider/functions/provider-policy.function";
import { AI_PLATFORM_OFF } from "../actions/api.action";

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
 * refused too. ACA-2554 g2 (CTO, 2 Dec 2026): every case here sets the gate explicitly (never the
 * environment's default), the cases the gate must not change run in both states, the gate's
 * production default (off) and an unreachable flag store are proven end to end, and so is an
 * operator's per-capability override on an athlete-data capability (Bedrock or refusal, gate on
 * or off). The pure rules are in provider-policy.test.ts and fallback.test.ts.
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
// Before ACA-4070 A chose the Claude API itself; since then no academy chooses a provider (owner,
// 9 Dec 2026) and A follows the platform like D: the athlete-data gate alone decides (3dd6051bb2).
let A: Academy;

/** Both gate states, for the cases the gate must not change (`it.each`). */
const GATE_STATES = [false, true] as const;
const gate = setAthleteDataGate;

beforeAll(async () => {
  orm = await getOrm();
  // Bedrock off (its default): the case ACA-2892 is about.
  await globalFlag("ai.provider.bedrock", false);
  await globalFlag("ai.provider.default", null);
  D = await academy("aiz2d", "default");
  A = await academy("aiz2a", "default");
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
  it.each(GATE_STATES)(
    "refuses an athlete-data call of an academy on the platform default: nothing spent or sent (gate %s)",
    async (on) => {
      await gate(on);
      llm.scriptBedrock([{ text: "should not run" }]);
      const before = await usageCount(D.tenantId);
      await expect(gen(D.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: ATHLETE_DATA_REFUSED,
      });
      llm.assertSentCount(0);
      expect(llm.bedrockCalls()).toHaveLength(0);
      expect(await usageCount(D.tenantId)).toBe(before);
    },
  );

  it.each(GATE_STATES)(
    "refuses the agent step too, with the same sentence (gate %s)",
    async (on) => {
      await gate(on);
      llm.scriptSteps([{ text: "should not run" }]);
      const { frames } = await stepOf(D.coach);
      expect(frames.at(-1)).toMatchObject({
        t: "error",
        code: "failed_precondition",
        message: ATHLETE_DATA_REFUSED,
      });
      expect(llm.stepCalls()).toHaveLength(0);
    },
  );

  it.each(GATE_STATES)(
    "refuses a capability the engine does not know as athlete data (fails closed, gate %s)",
    async (on) => {
      await gate(on);
      await expect(gen(D.coach, "zz.not-listed")).rejects.toMatchObject({
        code: "failed_precondition",
        message: ATHLETE_DATA_REFUSED,
      });
      llm.assertSentCount(0);
    },
  );

  it("runs the call of an academy that chose the Claude API itself (Settings → AI) while the gate is on", async () => {
    // Gate set on explicitly; gate off, the same call is refused (the last block).
    await gate(true);
    // The Claude API path: the fake engine under test answers (as "test"), never Bedrock.
    llm.scriptBedrock([{ text: "should not run" }]);
    const r = await gen(A.coach);
    expect(r.provider).not.toBe("bedrock");
    llm.assertSentCount(1);
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it.each(GATE_STATES)(
    "keeps a call without athlete data on the Claude API, as before (gate %s)",
    async (on) => {
      await gate(on);
      llm.scriptBedrock([{ text: "should not run" }]);
      const r = await gen(D.coach, "onboarding.structure");
      expect(r.provider).not.toBe("bedrock");
      llm.assertSentCount(1);
      expect(llm.bedrockCalls()).toHaveLength(0);
    },
  );

  it.each(GATE_STATES)(
    "Settings → AI still shows the provider a call without athlete data runs on (gate %s)",
    async (on) => {
      await gate(on);
      const s = await ai.aiSettings({ authData: D.owner });
      expect(s.provider).toBe("anthropic");
    },
  );
});

describe("Bedrock allowed: the platform default (the Claude API since ACA-2554) never takes athlete data", () => {
  it.each(GATE_STATES)(
    "an academy on 'Platform default' runs its athlete-data call on Bedrock with no provider flag set (gate %s)",
    async (on) => {
      await gate(on);
      await globalFlag("ai.provider.bedrock", true);
      await globalFlag("ai.provider.default", null);
      try {
        llm.scriptBedrock([{ text: "Start with rondos." }]);
        const r = await gen(D.coach);
        expect(r.provider).toBe("bedrock");
        expect(llm.bedrockCalls()).toHaveLength(1);
        llm.assertSentCount(0);
        // The platform default is the Claude API (owner decision, 2 Dec 2026), for calls without
        // athlete data only (ACA-2892 fix round).
        expect((await ai.aiSettings({ authData: D.owner })).defaultProvider).toBe("anthropic");
      } finally {
        await globalFlag("ai.provider.bedrock", false);
      }
    },
  );
});

describe("Bedrock allowed: an operator's Claude API route never takes athlete data (ACA-2892 fix round)", () => {
  beforeAll(async () => {
    await globalFlag("ai.provider.bedrock", true);
  });
  afterAll(async () => {
    for (const k of ["ai.provider.default", "ai.provider.byCapability"]) await globalFlag(k, null);
    await globalFlag("ai.provider.bedrock", false);
  });

  it.each(GATE_STATES)(
    "the Ops platform default on the Claude API: the athlete-data call runs on Bedrock (gate %s)",
    async (on) => {
      await gate(on);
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
    },
  );

  it.each(GATE_STATES)(
    "the Ops platform default on the Claude API still takes a call without athlete data (gate %s)",
    async (on) => {
      await gate(on);
      await globalFlag("ai.provider.default", "anthropic");
      llm.scriptBedrock([{ text: "should not run" }]);
      const r = await gen(D.coach, "onboarding.structure");
      expect(r.provider).not.toBe("bedrock");
      llm.assertSentCount(1);
      expect(llm.bedrockCalls()).toHaveLength(0);
    },
  );

  it.each(GATE_STATES)(
    "a per-capability override to the Claude API: the athlete-data call runs on Bedrock (gate %s)",
    async (on) => {
      await gate(on);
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
    },
  );

  it.each(GATE_STATES)(
    "the agent step follows the same rule under an override (gate %s)",
    async (on) => {
      await gate(on);
      await globalFlag("ai.provider.byCapability", '{"assistant.chat":"anthropic"}');
      llm.scriptBedrock([{ text: "Sami trained twice." }]);
      llm.scriptSteps([{ text: "should not run" }]);
      const { frames } = await stepOf(D.coach);
      expect(frames.at(-1)).not.toMatchObject({ t: "error" });
      expect(llm.stepCalls()).toHaveLength(0);
      expect(llm.bedrockCalls()).toHaveLength(1);
    },
  );

  it("the academy that chose the Claude API keeps it, whatever Ops says, while the gate is on", async () => {
    // Gate set on explicitly; gate off, the same call runs on Bedrock (the gate block below).
    await gate(true);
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

describe("an operator's per-capability override never carries athlete data to the Claude API (ACA-2554 g2, CTO 2 Dec 2026)", () => {
  afterAll(async () => {
    for (const k of ["ai.provider.byCapability", "ai.provider.default"]) await globalFlag(k, null);
    await globalFlag("ai.provider.bedrock", false);
  });

  it.each(GATE_STATES)(
    "an override to the Claude API on an athlete-data capability, Bedrock off, no academy choice: refused (gate %s)",
    async (on) => {
      await gate(on);
      await globalFlag("ai.provider.bedrock", false);
      await globalFlag("ai.provider.byCapability", '{"coach.brief":"anthropic"}');
      llm.scriptBedrock([{ text: "should not run" }]);
      const before = await usageCount(D.tenantId);
      await expect(gen(D.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: ATHLETE_DATA_REFUSED,
      });
      llm.assertSentCount(0);
      expect(llm.bedrockCalls()).toHaveLength(0);
      expect(await usageCount(D.tenantId)).toBe(before);
    },
  );

  it.each(GATE_STATES)(
    "an override to the Claude API on a capability without athlete data: the Claude API (gate %s)",
    async (on) => {
      await gate(on);
      await globalFlag("ai.provider.bedrock", true);
      await globalFlag("ai.provider.default", "bedrock");
      await globalFlag("ai.provider.byCapability", '{"onboarding.structure":"anthropic"}');
      llm.scriptBedrock([{ text: "should not run" }]);
      const r = await gen(D.coach, "onboarding.structure");
      expect(r.provider).not.toBe("bedrock");
      llm.assertSentCount(1);
      expect(llm.bedrockCalls()).toHaveLength(0);
    },
  );
});

describe("the gate's production default is off: a missing key or an unreachable store means off (ACA-2554 g2, CTO 2 Dec 2026)", () => {
  const G = "ai.provider.anthropicAthleteData";
  afterAll(async () => {
    flagEnvForTest(null);
    flagStoreUnreachableForTest(false);
    for (const k of [G, "ai.provider.default", "ai.provider.byCapability"])
      await globalFlag(k, null);
    await globalFlag("ai.provider.bedrock", false);
  });

  it("production with no stored gate: off, so the academy that chose the Claude API runs athlete data on Bedrock or is refused", async () => {
    // The key absent from the store (no override); Bedrock and the provider default at their
    // production defaults too.
    for (const k of [G, "ai.provider.bedrock", "ai.provider.default", "ai.provider.byCapability"])
      await globalFlag(k, null);
    flagEnvForTest("production");
    try {
      expect(await config.capabilityFlag({ key: G }, { authData: A.coach })).toEqual({
        on: false,
        source: "store",
      });
      llm.scriptBedrock([{ text: "Start with rondos." }]);
      const out = await gen(A.coach).then(
        (r) => r.provider,
        (e: unknown) => (e as { message?: string }).message,
      );
      expect(["bedrock", ATHLETE_DATA_REFUSED]).toContain(out);
      // Nothing reached the Claude API.
      llm.assertSentCount(0);
      // Bedrock switched off (the kill switch): refused, never the Claude API.
      await globalFlag("ai.provider.bedrock", false);
      await expect(gen(A.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: ATHLETE_DATA_REFUSED,
      });
      llm.assertSentCount(0);
    } finally {
      flagEnvForTest(null);
    }
  });

  it("the flag store unreachable: a stored ON is not trusted and nothing reaches the Claude API", async () => {
    await gate(true);
    await globalFlag("ai.provider.bedrock", false);
    llm.scriptBedrock([{ text: "should not run" }]);
    const before = await usageCount(A.tenantId);
    flagStoreUnreachableForTest(true);
    try {
      // Config answers the catalogue default, marked "defaults": the engine never trusts it.
      expect(await config.capabilityFlag({ key: G }, { authData: A.coach })).toMatchObject({
        source: "defaults",
      });
      // The engine's kill switch fails closed first (`ai.engine`, store only): refused before
      // any provider, so athlete data goes nowhere.
      await expect(gen(A.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: AI_PLATFORM_OFF,
      });
    } finally {
      flagStoreUnreachableForTest(false);
    }
    llm.assertSentCount(0);
    expect(llm.bedrockCalls()).toHaveLength(0);
    expect(await usageCount(A.tenantId)).toBe(before);
  });
});
