import { ATTESTATIONS } from "@academorix/api";
import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, config, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import {
  AI_CAP_REACHED,
  AI_NOTICE_REQUIRED,
  AI_OFF,
  AI_PLATFORM_OFF,
  PROVIDER_FAILED,
  callsByCapability,
  creditSource,
} from "../modules/ai/actions/api.action";
import { FAKE_PREFIX } from "../modules/ai/functions/engine.function";
import { fakeAi } from "./fake-ai";
import {
  AI_MODEL_UNAVAILABLE,
  AI_REFUSED,
} from "../modules/provider/functions/provider-status.function";
import { AiUsageMonthlyRow, AiUsageRow } from "../database/entities/entities";
import { ERASED_USER, onAccountErased } from "../modules/ai/listeners/member-erasure.listener";
import { getOrm } from "../database/orm";
import {
  flagEnvForTest,
  flagStoreUnreachableForTest,
} from "../../../config/src/modules/flags/services/store.service";
import { athleteDataGateForFile } from "./test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * The engine (api.ts): off until an admin turns it on, settings need settings.tenant.edit,
 * redaction before the (fake, test-only) provider, metering + the monthly cap. Tenant isolation
 * lives in isolation.test.ts.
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

const gen = (who: AuthData, prompt = "Summarise the week") =>
  ai.generate({ capability: "coach.brief", system: "Be brief.", prompt }, { authData: who });
const set = (
  who: AuthData,
  over: Partial<{ enabled: boolean; provider: string; monthlyCap: number | null }> = {},
) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "default",
      monthlyCap: null,
      ...over,
    },
    { authData: who },
  );

beforeAll(async () => {
  A = await academy("aien");
});

describe("ai engine", () => {
  it("is off by default: generate is refused with a stable message", async () => {
    const s = await ai.aiSettings({ authData: A.owner });
    expect(s).toMatchObject({ enabled: false, canManage: true, provider: "anthropic" });
    // The Claude API is the launch provider; Bedrock is hidden while its operator flag is off.
    expect(s.providers.map((p) => [p.id, p.secretName])).toEqual([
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
    // No academy chooses a provider (owner, 9 Dec 2026, ACA-4070): any choice but "default" is refused.
    for (const provider of ["bedrock", "anthropic"])
      await expect(set(A.owner, { provider })).rejects.toMatchObject({
        code: "failed_precondition",
        message: expect.stringContaining("Academorix chooses the AI provider"),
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

describe("creditSource (row 20.32)", () => {
  it("spends the plan's credits first, then purchased top-ups", () => {
    expect(creditSource("starter", null, 99)).toBe("plan");
    expect(creditSource("starter", null, 100)).toBe("top_up");
    expect(creditSource("pro", null, 500)).toBe("top_up");
  });
  it("the admin cap stops earlier and top-ups never lift it", () => {
    expect(creditSource("starter", 40, 40)).toBe("stop");
    expect(creditSource("starter", 500, 100)).toBe("top_up");
    expect(creditSource("starter", 500, 500)).toBe("stop");
  });
  it("Enterprise and no plan record are unlimited unless the admin caps them", () => {
    expect(creditSource("enterprise", null, 1_000_000)).toBe("plan");
    expect(creditSource("enterprise", 10, 10)).toBe("stop");
    expect(creditSource(null, null, 5_000)).toBe("plan");
    expect(creditSource(null, 0, 0)).toBe("stop");
  });
});

describe("AI credits gate (row 20.32)", () => {
  const urls = {
    successUrl: "https://app.academorix.test/settings/billing?done=1",
    cancelUrl: "https://app.academorix.test/settings/billing?done=0",
  };

  it("Starter with no admin cap stops at 100, then spends a purchased top-up", async () => {
    const S = await academy("aist");
    await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, { authData: S.owner });
    await set(S.owner);
    // 100 answered calls this month (fake-engine rows, written directly to keep the test fast).
    await withTenant(await getOrm(), { tenantID: S.tenantId }, (em) =>
      em.execute(
        `INSERT INTO ai_usage (id, tenant_id, user_id, capability, provider, model, input_tokens,
                               output_tokens, redactions, context_records, outcome, created_at)
         SELECT gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid,
                gen_random_uuid(), 'coach.brief', 'fake', 'fake', 0, 0, 0, 0, 'ok', now()
           FROM generate_series(1, 100)`,
      ),
    );
    await expect(gen(S.coach)).rejects.toMatchObject({
      code: "resource_exhausted",
      message: AI_CAP_REACHED,
    });

    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "starter", interval: "month", ...urls },
      { authData: S.owner },
    );
    await tenancy.buyAiTopUp(
      { idempotencyKey: idem(), pack: "ai_100", ...urls },
      { authData: S.owner },
    );
    await expect(gen(S.coach)).resolves.toMatchObject({ aiGenerated: true });
    expect((await tenancy.aiTopUpBalance({}, { authData: S.owner })).remaining).toBe(99);

    // The admin's own cap still stops it, top-ups or not.
    await set(S.owner, { monthlyCap: 101 });
    await expect(gen(S.coach)).rejects.toMatchObject({ code: "resource_exhausted" });
  });
});

describe("platform kill switch (ai.engine)", () => {
  const operator: AuthData = {
    ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
    secondFactor: "totp",
  };
  const flag = (value: boolean | null) =>
    config.setFlagOverride(
      { idempotencyKey: idem(), layer: "global", key: "ai.engine", value, reason: "test" },
      { authData: operator },
    );

  it("global inference is refused until the revised assessment is acknowledged (review F12)", async () => {
    // The assessment flag is an attestation (ACA-2587): switching it on names the version of the
    // statement confirmed.
    const attestedVersion = ATTESTATIONS["ai.anthropic.globalAssessed"].version;
    const setFlag = (key: string, value: string | boolean | null) =>
      config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "global",
          key,
          value,
          reason: "test",
          ...(key === "ai.anthropic.globalAssessed" ? { attestedVersion } : {}),
        },
        { authData: operator },
      );
    await expect(setFlag("ai.anthropic.inferenceGeo", "global")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await setFlag("ai.anthropic.globalAssessed", true);
    try {
      await expect(setFlag("ai.anthropic.inferenceGeo", "global")).resolves.toMatchObject({
        after: "global",
      });
    } finally {
      await setFlag("ai.anthropic.inferenceGeo", null);
      await setFlag("ai.anthropic.globalAssessed", null);
    }
    // "us" never needs it.
    await expect(setFlag("ai.anthropic.inferenceGeo", "us")).resolves.toMatchObject({
      after: "us",
    });
    await setFlag("ai.anthropic.inferenceGeo", null);
  });

  it("the operator model check calls no provider while the switch is off (review F10)", async () => {
    await flag(false);
    try {
      await expect(ai.checkModels({ authData: operator })).rejects.toMatchObject({
        code: "failed_precondition",
        message: AI_PLATFORM_OFF,
      });
    } finally {
      await flag(null);
    }
    // On: it reaches the test-environment guard (no real call in tests).
    await expect(ai.checkModels({ authData: operator })).rejects.toMatchObject({
      message: "the model check never runs in tests",
    });
  });

  it("staging and a fresh production environment read the engine on with no stored override (owner decision 2026-11-25); an operator's global off still wins", async () => {
    const P = await academy("aiprod");
    await flag(null); // no stored override: the catalogue default decides
    const llm = fakeAi();
    const usageRows = async () =>
      withTenant(await getOrm(), { tenantID: P.tenantId }, (em) => em.count(AiUsageRow, {}));
    // The academy's own switch on, with the current AI notice accepted (set() sends both).
    expect((await set(P.owner)).enabled).toBe(true);
    flagEnvForTest("staging");
    try {
      expect(await config.capabilityFlag({ key: "ai.engine" }, { authData: P.coach })).toEqual({
        on: true,
        source: "store",
      });
    } finally {
      flagEnvForTest(null);
    }
    flagEnvForTest("production");
    try {
      expect(await config.capabilityFlag({ key: "ai.engine" }, { authData: P.coach })).toEqual({
        on: true,
        source: "store",
      });
      expect((await gen(P.coach)).aiGenerated).toBe(true);
      llm.assertSentCount(1);
      expect(await usageRows()).toBe(1);

      // The kill switch stays: an operator's global off refuses before the provider.
      await flag(false);
      await expect(gen(P.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: AI_PLATFORM_OFF,
      });
      expect(await ai.availability({ authData: P.coach })).toEqual({
        on: false,
        reason: "platform_off",
        message: AI_PLATFORM_OFF,
      });
      llm.assertSentCount(1); // no second provider call
      expect(await usageRows()).toBe(1); // nothing more metered
    } finally {
      flagEnvForTest(null);
      llm.restore();
      await flag(null);
    }
  });

  it("off: every call is refused before the provider and nothing is metered; on again: works", async () => {
    const K = await academy("aiks");
    expect((await set(K.owner)).enabled).toBe(true); // the academy's own switch stays on
    await flag(false);
    try {
      await expect(gen(K.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: AI_PLATFORM_OFF,
      });
      // ai.stream goes through the same prepare() (the encore test client can't open the
      // stream socket with auth; see assistant/chat.test.ts), so generate covers both.
      // Surfaces without a model call (MCP, C11) read the same answer.
      expect(await ai.availability({ authData: K.coach })).toEqual({
        on: false,
        reason: "platform_off",
        message: AI_PLATFORM_OFF,
      });
      // No provider call reached metering: no usage row at all.
      expect((await ai.aiSettings({ authData: K.owner })).usage?.calls ?? 0).toBe(0);
    } finally {
      await flag(null); // back to the default (on under encore test), so other tests are unaffected
    }
    expect((await gen(K.coach)).aiGenerated).toBe(true);
    expect(await ai.availability({ authData: K.coach })).toEqual({
      on: true,
      reason: null,
      message: null,
    });
    await set(K.owner, { enabled: false });
    expect(await ai.availability({ authData: K.coach })).toEqual({
      on: false,
      reason: "academy_off",
      message: AI_OFF,
    });
  });
});

describe("the kill switch fails closed when the flag store can't be read (review F2)", () => {
  it("generate and availability (MCP, the apps) answer off while the store is unreachable", async () => {
    const U = await academy("aiunr");
    expect((await set(U.owner)).enabled).toBe(true);
    flagStoreUnreachableForTest(true);
    try {
      // ai.engine defaults to on in development (encore test); a default is never trusted.
      await expect(gen(U.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: AI_PLATFORM_OFF,
      });
      expect(await ai.availability({ authData: U.coach })).toEqual({
        on: false,
        reason: "platform_off",
        message: AI_PLATFORM_OFF,
      });
    } finally {
      flagStoreUnreachableForTest(false);
    }
    expect((await ai.aiSettings({ authData: U.owner })).usage?.calls ?? 0).toBe(0);
    expect((await gen(U.coach)).aiGenerated).toBe(true);
  });
});

describe("usage retention (DPIA C7)", () => {
  it("keeps per-call detail for 13 months, then folds it into monthly totals without user ids", async () => {
    const U = await academy("aiusg");
    await set(U.owner);
    await gen(U.coach);
    await gen(U.coach);
    const orm = await getOrm();
    const counts = () =>
      withTenant(orm, { tenantID: U.tenantId }, async (em) => ({
        detail: await em.count(AiUsageRow, {}),
        totals: await em.find(AiUsageMonthlyRow, {}),
      }));
    const month = 31 * 86_400_000;
    await ai.foldOldUsage({ at: new Date(Date.now() + 12 * month).toISOString() });
    expect((await counts()).detail).toBe(2);
    await ai.foldOldUsage({ at: new Date(Date.now() + 15 * month).toISOString() });
    const after = await counts();
    expect(after.detail).toBe(0);
    expect(after.totals).toHaveLength(1);
    expect(after.totals[0]).toMatchObject({ capability: "coach.brief", outcome: "ok", calls: 2 });
    expect(JSON.stringify(after.totals)).not.toContain("usr_");
  });
});

describe("member account erased (DPIA C8)", () => {
  it("keeps the academy's usage counts but removes who made each call", async () => {
    const M = await academy("aimer");
    await set(M.owner);
    await gen(M.coach);
    await gen(M.owner);
    const orm = await getOrm();
    const by = (userId: string) =>
      withTenant(orm, { tenantID: M.tenantId }, (em) => em.count(AiUsageRow, { userId }));
    expect(await by(M.coach.userID)).toBe(1);
    await onAccountErased({ version: 1, userId: M.coach.userID });
    expect(await by(M.coach.userID)).toBe(0);
    expect(await by(ERASED_USER)).toBe(1);
    expect(await by(M.owner.userID)).toBe(1);
    expect((await ai.aiSettings({ authData: M.owner })).usage?.calls).toBe(2);
  });
});

describe("turning AI on needs the notice accepted (owner decision, DPIA)", () => {
  it("is refused without the current notice version; accepted, it turns on", async () => {
    const N = await academy("ainot");
    const turnOn = (acceptedNotice?: string) =>
      ai.updateAiSettings(
        {
          idempotencyKey: idem(),
          enabled: true,
          provider: "default",
          monthlyCap: null,
          ...(acceptedNotice !== undefined ? { acceptedNotice } : {}),
        },
        { authData: N.owner },
      );
    await expect(turnOn()).rejects.toMatchObject({
      code: "failed_precondition",
      message: AI_NOTICE_REQUIRED,
    });
    await expect(turnOn("2020-01-01")).rejects.toMatchObject({ code: "failed_precondition" });
    expect((await ai.aiSettings({ authData: N.owner })).enabled).toBe(false); // default stays off
    expect((await turnOn(AI_NOTICE_VERSION)).enabled).toBe(true);
    // Already on: saving other settings needs no new acceptance.
    const saved = await ai.updateAiSettings(
      { idempotencyKey: idem(), enabled: true, provider: "default", monthlyCap: 50 },
      { authData: N.owner },
    );
    expect(saved).toMatchObject({ enabled: true, monthlyCap: 50 });
  });
});

describe("the provider refuses the model (403 / 404)", () => {
  it("answers one stable failed_precondition, never the provider's text; other failures stay unavailable", async () => {
    const P = await academy("aimod");
    await set(P.owner);
    const llm = fakeAi();
    try {
      for (const status of [401, 402, 403, 404]) {
        llm.failNext(status);
        const err = await gen(P.coach).catch((e: unknown) => e);
        expect(err).toMatchObject({ code: "failed_precondition", message: AI_MODEL_UNAVAILABLE });
        expect(String((err as Error).message)).not.toContain("fake provider error");
      }
      // Other failures: one fixed sentence, never the provider's text (review F11).
      for (const status of [400, 429, 503, 529]) {
        llm.failNext(status);
        const other = await gen(P.coach).catch((e: unknown) => e);
        expect(other).toMatchObject({ code: "unavailable", message: PROVIDER_FAILED });
        expect(String((other as Error).message)).not.toContain("fake");
      }
      // The failed calls are metered as errors, none as answered.
      expect((await ai.aiSettings({ authData: P.owner })).usage?.calls).toBe(0);
      // Settings show the model each provider is called with.
      const s = await ai.aiSettings({ authData: P.owner });
      expect(s.providers[0]).toMatchObject({
        id: "anthropic",
        model: "claude-sonnet-5-5",
      });
    } finally {
      llm.restore();
    }
  });

  it("the operator model check never runs in tests and is operator-only", async () => {
    const P = await academy("aichk");
    await expect(ai.checkModels({ authData: P.owner })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});

describe("the model declines (stop_reason refusal)", () => {
  it("answers a stable AI_REFUSED, never an empty answer", async () => {
    const R = await academy("airef");
    await set(R.owner);
    const llm = fakeAi();
    try {
      llm.refuseNext();
      await expect(gen(R.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: AI_REFUSED,
      });
      expect((await gen(R.coach)).text).toContain(FAKE_PREFIX); // the next call answers
    } finally {
      llm.restore();
    }
  });
});

describe("credits per question (C2, ai.step)", () => {
  it("a question's later steps cost nothing; its first step is the one credit", async () => {
    const Q = await academy("aiturn");
    await set(Q.owner, { monthlyCap: 1 });
    const orm = await getOrm();
    const turnId = "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b";
    const row = (step: number) => ({
      id: newPublicId("aiCall"),
      tenantId: Q.tenantId,
      userId: Q.coach.userID,
      capability: "assistant.chat",
      provider: "test",
      model: "test-steps",
      inputTokens: 10,
      outputTokens: 5,
      redactions: 0,
      contextRecords: 0,
      outcome: "ok",
      createdAt: new Date(),
      turnId,
      step,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      serverToolUses: 0,
    });
    await withTenant(orm, { tenantID: Q.tenantId }, async (em) => {
      for (const step of [2, 3, 4, 5, 6]) em.create(AiUsageRow, row(step));
      await em.flush();
    });
    // Five later steps of a question: under a cap of one credit, a call still goes ahead.
    await expect(gen(Q.coach)).resolves.toMatchObject({ aiGenerated: true });
    // That one-shot call was the credit: the next is refused.
    await expect(gen(Q.coach)).rejects.toMatchObject({ message: AI_CAP_REACHED });
    // Settings → AI counts credits (questions), tokens of every step.
    await set(Q.owner, { monthlyCap: null });
    const s = await ai.aiSettings({ authData: Q.owner });
    expect(s.usage?.calls).toBe(1);
    expect(s.usage?.inputTokens).toBeGreaterThanOrEqual(50);
  });
});

describe("the academy switch lives in the Settings Service, behind the notice (review F1, F6)", () => {
  const putSetting = (who: AuthData, key: string, value: unknown) =>
    settings.putValue({ idempotencyKey: idem(), scope: "tenant", key, value }, { authData: who });
  /** Values saved past PUT /ai/settings (the 042 import, the registry move, any other path). */
  const saveDirect = (tenantId: string, values: Record<string, unknown>) =>
    settings.importLegacyOverrides({
      actor: "system:test",
      rows: Object.entries(values).map(([key, value]) => ({
        layer: "tenant" as const,
        tenantId,
        key,
        value,
      })),
    });
  const off = { on: false, reason: "academy_off", message: AI_OFF };

  it("the generic settings write refuses the switch and the accepted notice", async () => {
    const G = await academy("aigen");
    for (const [key, value] of [
      ["ai.enabled", true],
      ["ai.noticeAccepted", AI_NOTICE_VERSION],
    ] as const) {
      await expect(putSetting(G.owner, key, value)).rejects.toMatchObject({
        code: "failed_precondition",
      });
      await expect(
        settings.resetValue(
          { idempotencyKey: idem(), scope: "tenant", key },
          { authData: G.owner },
        ),
      ).rejects.toMatchObject({ code: "failed_precondition" });
    }
    expect(await ai.availability({ authData: G.coach })).toEqual(off);
    await expect(gen(G.coach)).rejects.toMatchObject({ message: AI_OFF });
  });

  it("a switch saved on without the notice reads as off everywhere", async () => {
    const S = await academy("aiskip");
    await saveDirect(S.tenantId, { "ai.enabled": true });
    expect(await ai.availability({ authData: S.coach })).toEqual(off);
    await expect(gen(S.coach)).rejects.toMatchObject({
      code: "failed_precondition",
      message: AI_OFF,
    });
    expect((await ai.aiSettings({ authData: S.owner })).enabled).toBe(false);
    // Turning it on in Settings → AI still needs the notice.
    await expect(
      ai.updateAiSettings(
        { idempotencyKey: idem(), enabled: true, provider: "default", monthlyCap: null },
        { authData: S.owner },
      ),
    ).rejects.toMatchObject({ message: AI_NOTICE_REQUIRED });
  });

  it("a new notice version needs a new acceptance (addendum D3)", async () => {
    const V = await academy("aibump");
    const on = await set(V.owner);
    expect(on).toMatchObject({ enabled: true, noticeOutdated: false });
    expect((await ai.availability({ authData: V.coach })).on).toBe(true);
    // The notice changed since the admin accepted it: the version before the A9 wording
    // (two providers, stored in the UAE) is what academies accepted until 2026-11-13.
    expect(AI_NOTICE_VERSION).not.toBe("2026-11-11.3");
    await saveDirect(V.tenantId, { "ai.noticeAccepted": "2026-11-11.3" });
    expect(await ai.availability({ authData: V.coach })).toEqual(off);
    await expect(gen(V.coach)).rejects.toMatchObject({ message: AI_OFF });
    // Settings → AI tells owners and staff why: the switch is on, the notice is outdated.
    expect(await ai.aiSettings({ authData: V.owner })).toMatchObject({
      enabled: false,
      noticeOutdated: true,
      canManage: true,
    });
    expect((await ai.aiSettings({ authData: V.coach })).noticeOutdated).toBe(true);
    // Saving without accepting the current notice is refused, so is accepting the old one;
    // accepting the current one turns AI back on.
    for (const acceptedNotice of [undefined, "2026-11-11.3"])
      await expect(
        ai.updateAiSettings(
          {
            idempotencyKey: idem(),
            enabled: true,
            provider: "default",
            monthlyCap: null,
            ...(acceptedNotice ? { acceptedNotice } : {}),
          },
          { authData: V.owner },
        ),
      ).rejects.toMatchObject({ message: AI_NOTICE_REQUIRED });
    expect(await set(V.owner)).toMatchObject({ enabled: true, noticeOutdated: false });
    expect((await gen(V.coach)).aiGenerated).toBe(true);
    // An academy that turned AI off is off, not outdated: nothing to re-accept.
    await set(V.owner, { enabled: false });
    await saveDirect(V.tenantId, { "ai.noticeAccepted": "2026-11-11.3" });
    expect(await ai.aiSettings({ authData: V.owner })).toMatchObject({
      enabled: false,
      noticeOutdated: false,
    });
  });

  it("an academy that had AI on in the former table and turns it off after the move is off", async () => {
    const L = await academy("aimove");
    await set(L.owner); // on, through the Settings Service, notice accepted
    // The former ai_settings row still says on (written before the move to the Settings Service).
    await withTenant(await getOrm(), { tenantID: L.tenantId }, (em) =>
      em.execute(
        `INSERT INTO ai_settings (id, tenant_id, enabled, provider, updated_by, updated_at)
         VALUES (gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid,
                 true, 'anthropic', gen_random_uuid(), now())`,
      ),
    );
    await set(L.owner, { enabled: false });
    // availability is what the MCP billing tools and the apps read (C11): off.
    expect(await ai.availability({ authData: L.coach })).toEqual(off);
    await expect(gen(L.coach)).rejects.toMatchObject({ message: AI_OFF });
  });
});
