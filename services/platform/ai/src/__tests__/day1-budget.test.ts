import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  AI_NOTICE_VERSION,
  aiCreditMonth,
  aiCreditResetsAt,
  DEFAULT_AI_MEMBER_CAP,
} from "@academorix/domain";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { flagEnvForTest } from "../../../config/src/modules/flags/services/store.service";
import {
  AI_MONTHLY_BUDGET_REACHED,
  AI_PUBLIC_DAILY_CAP_REACHED,
  budgetPercent,
  budgetReached,
  platformSpend,
  utcDayStart,
} from "../modules/ai/services/budget.service";
import { resetDay } from "../modules/credits/functions/credits.function";
import { AiCreditAlertRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { athleteDataGateForFile } from "./test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * AI day 1 (owner decision 2026-11-25, "enable all ai day 1"; CTO additions the same day):
 *  1. With the PRODUCTION catalogue defaults and no stored override, the engine is on and
 *     token-priced credits are on (owner approval 27 Nov, relayed by the CTO, logged on FIG-88:
 *     `ai.credits.tokenPriced` is on from launch). With no academy override, the per-member cap
 *     (150) refuses the member's next question, the academy's 80% / 100% alerts go out once each,
 *     and the academy pauses at 100% of its credits.
 *  2. The platform's monthly spend ceiling (`ai.budget.monthlyCapMicros`, budget.ts): the 80% /
 *     100% operator alert once each, then every new call is refused, member and platform alike.
 *  3. The public help chat's daily cap (`ai.publicHelp.dailyCapCredits`): refused once today's
 *     public spend reaches it; 0 = no public question reaches a model.
 * A fake-engine answer is a few tokens: 1 credit, a few hundred micro-US$ at most.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const globalFlag = (key: string, value: boolean | number | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );
const tenantFlag = (tenantId: string, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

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
  const owner = as("owner");
  // Pro: 1,000 Sidekick credits a month.
  await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, { authData: owner });
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: owner },
  );
  return { ...t, owner, as };
}
type Academy = Awaited<ReturnType<typeof academy>>;

const gen = (who: AuthData) =>
  ai.generate(
    { capability: "coach.brief", system: "Be brief.", prompt: "Summarise the week" },
    { authData: who },
  );

/** Charged usage this month, written directly (one row of `credits`). */
async function seed(A: Academy, credits: number, userId: string | null = null) {
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO ai_usage (id, tenant_id, user_id, capability, provider, model, input_tokens,
                             output_tokens, redactions, context_records, outcome, created_at,
                             credits, cost_micros, price_version)
       VALUES (gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?,
               'coach.brief', 'anthropic', 'seed', 0, 0, 0, 0, 'ok', now(), ?, 0, 'seed')`,
      [userId ? fromPublicId("user", userId) : randomUUID(), credits],
    ),
  );
}

const creditAlerts = async (A: Academy) =>
  (
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(AiCreditAlertRow, { pool: "credits" }, { orderBy: { threshold: "asc" } }),
    )
  ).map((r) => r.threshold);

const sql = async <T extends Record<string, unknown>[] = Record<string, unknown>[]>(
  q: string,
  params: unknown[] = [],
) => (await getOrm()).em.fork().getConnection().execute<T>(q, params);

/** This month's platform spend set to `micros`, and its alerts cleared (the table is global). */
async function setSpend(micros: number) {
  const month = aiCreditMonth();
  await sql(
    `INSERT INTO ai_platform_spend (month, cost_micros, updated_at) VALUES (?, ?, now())
     ON CONFLICT (month) DO UPDATE SET cost_micros = EXCLUDED.cost_micros`,
    [month, micros],
  );
}
const budgetAlerts = async () =>
  (
    await sql<{ threshold: number }[]>(
      "SELECT threshold FROM ai_platform_budget_alerts WHERE month = ? ORDER BY threshold",
      [aiCreditMonth()],
    )
  ).map((r) => Number(r.threshold));

const platformAuth = () => ({
  authData: authAs({ tenantID: null, name: "Academorix public help" }),
});
const publicAsk = () =>
  ai.generatePlatform(
    { bucket: "public", capability: "public.help", system: "Answer from the docs.", prompt: "Hi" },
    platformAuth(),
  );

const resets = resetDay(aiCreditResetsAt());

describe("AI day 1: production defaults with no stored override", () => {
  it("the engine and token pricing are on: the 150 member cap, the 80% / 100% alerts, the 100% pause", async () => {
    const A = await academy("aid1p");
    flagEnvForTest("production");
    try {
      expect(await config.capabilityFlag({ key: "ai.engine" }, { authData: A.owner })).toEqual({
        on: true,
        source: "store",
      });
      // Token-priced credits are on from launch (owner approval 27 Nov, ACA-2915): the
      // production default alone applies the cap, the alerts and the pause; no academy override.
      expect(
        await config.capabilityFlag({ key: "ai.credits.tokenPriced" }, { authData: A.owner }),
      ).toEqual({ on: true, source: "store" });
      expect(DEFAULT_AI_MEMBER_CAP).toBe(150);

      // The member cap (150 by default): the 150th credit is spent, the next question refused.
      const coach = A.as("coach");
      await seed(A, DEFAULT_AI_MEMBER_CAP - 1, coach.userID);
      await expect(gen(coach)).resolves.toMatchObject({ aiGenerated: true, credits: 1 });
      await expect(gen(coach)).rejects.toMatchObject({
        code: "resource_exhausted",
        message: `You've used your ${DEFAULT_AI_MEMBER_CAP} AI credits for this month. They reset on ${resets}.`,
      });
      expect(await creditAlerts(A)).toEqual([]);

      // The academy (Pro, 1,000 credits): 80% alert once, 100% alert once, then paused.
      const other = A.as("coach");
      await seed(A, 799 - DEFAULT_AI_MEMBER_CAP); // 799 used
      await gen(other); // 800 of 1,000
      expect(await creditAlerts(A)).toEqual([80]);
      await seed(A, 199); // 999
      await gen(A.as("coach")); // 1,000 of 1,000
      expect(await creditAlerts(A)).toEqual([80, 100]);
      await expect(gen(A.as("coach"))).rejects.toMatchObject({
        code: "resource_exhausted",
        message: `This academy's AI credits for this month are used up. They reset on ${resets}; an owner can add credits in Billing.`,
      });
      expect(await creditAlerts(A)).toEqual([80, 100]);
    } finally {
      flagEnvForTest(null);
    }
  });

  it("the platform ceiling reads US$200 in production and none in development", async () => {
    const A = await academy("aid1c");
    flagEnvForTest("production");
    try {
      expect(
        await config.capabilityNumber({ key: "ai.budget.monthlyCapMicros" }, { authData: A.owner }),
      ).toEqual({ value: 200_000_000 });
    } finally {
      flagEnvForTest(null);
    }
    expect(
      await config.capabilityNumber({ key: "ai.budget.monthlyCapMicros" }, { authData: A.owner }),
    ).toEqual({ value: 0 });
  });
});

describe("platform monthly spend ceiling (ai.budget.monthlyCapMicros)", () => {
  it("alerts at 80% and 100% once each, then refuses every new call until it is raised", async () => {
    const L = await academy("aid1b"); // the legacy count
    const P = await academy("aid1q"); // token-priced
    await tenantFlag(P.tenantId, "ai.credits.tokenPriced", true);
    await sql("DELETE FROM ai_platform_budget_alerts WHERE month = ?", [aiCreditMonth()]);
    await globalFlag("ai.budget.monthlyCapMicros", 1_000_000); // US$1
    try {
      await setSpend(799_999);
      await expect(gen(L.as("coach"))).resolves.toMatchObject({ aiGenerated: true });
      expect(await platformSpend()).toBeGreaterThan(799_999);
      expect(await budgetAlerts()).toEqual([80]);
      await gen(P.as("coach")); // still under: no second 80%
      expect(await budgetAlerts()).toEqual([80]);

      await setSpend(999_999);
      await expect(gen(P.as("coach"))).resolves.toMatchObject({ aiGenerated: true });
      expect(await budgetAlerts()).toEqual([80, 100]);

      const refused = { code: "resource_exhausted", message: AI_MONTHLY_BUDGET_REACHED };
      await expect(gen(L.as("coach"))).rejects.toMatchObject(refused);
      await expect(gen(P.as("coach"))).rejects.toMatchObject(refused);
      await expect(publicAsk()).rejects.toMatchObject(refused);
      expect(await budgetAlerts()).toEqual([80, 100]);

      // Raised (an operator's global override): calls run again.
      await globalFlag("ai.budget.monthlyCapMicros", 2_000_000);
      await expect(gen(L.as("coach"))).resolves.toMatchObject({ aiGenerated: true });
    } finally {
      await globalFlag("ai.budget.monthlyCapMicros", null);
      await tenantFlag(P.tenantId, "ai.credits.tokenPriced", null);
    }
    // No ceiling (the development default): runs whatever the month's spend.
    await expect(gen(L.as("coach"))).resolves.toMatchObject({ aiGenerated: true });
  });

  it("budgetReached: 0 is no ceiling; at or over the ceiling is reached", () => {
    expect(budgetReached(10 ** 12, 0)).toBe(false);
    expect(budgetReached(199_999_999, 200_000_000)).toBe(false);
    expect(budgetReached(200_000_000, 200_000_000)).toBe(true);
  });
});

describe("public help chat daily cap (ai.publicHelp.dailyCapCredits)", () => {
  it("refuses once today's public spend reaches the cap; 0 lets no public question through", async () => {
    const id = randomUUID();
    await globalFlag("ai.publicHelp.dailyCapCredits", 1_000_000);
    try {
      await expect(publicAsk()).resolves.toMatchObject({ aiGenerated: true });
      // Today's public spend: whatever is there, then one row that reaches a 1-credit cap.
      await sql(
        `INSERT INTO ai_platform_usage (id, bucket, capability, provider, model, input_tokens,
                                        output_tokens, cost_micros, outcome, created_at)
         VALUES (?, 'public', 'public.help', 'anthropic', 'seed', 0, 0, 10000, 'ok', now())`,
        [id],
      );
      await globalFlag("ai.publicHelp.dailyCapCredits", 1);
      const refused = { code: "resource_exhausted", message: AI_PUBLIC_DAILY_CAP_REACHED };
      await expect(publicAsk()).rejects.toMatchObject(refused);
      await globalFlag("ai.publicHelp.dailyCapCredits", 0);
      await expect(publicAsk()).rejects.toMatchObject(refused);
      // The operator bucket is not capped by the public chat's figure. (The operator's assistant
      // with no academy chosen: triage names its ticket's academy, ACA-2747.)
      await expect(
        ai.generatePlatform(
          {
            bucket: "operator",
            capability: "operator.assistant",
            system: "Triage.",
            prompt: "A ticket",
            // ACA-2896: support text runs on the Claude API (Bedrock off here) only redacted.
            redacted: true,
          },
          platformAuth(),
        ),
      ).resolves.toMatchObject({ aiGenerated: true });
    } finally {
      await sql("DELETE FROM ai_platform_usage WHERE id = ?", [id]);
      await globalFlag("ai.publicHelp.dailyCapCredits", null);
    }
  });

  it("counts from 00:00 UTC", () => {
    expect(utcDayStart(new Date("2026-11-25T23:59:59.000Z")).toISOString()).toBe(
      "2026-11-25T00:00:00.000Z",
    );
  });
});

describe("the owner's cap reading on the Ops AI spend screen (ACA-1400, AI-D15)", () => {
  const reading = async () =>
    (await ai.aiOperatorSpend({ months: 1 }, { authData: operator })).platform;

  it("serves the ceiling, this month's spend against it, the alerts sent and the public daily cap", async () => {
    const month = aiCreditMonth();
    await sql("DELETE FROM ai_platform_budget_alerts WHERE month = ?", [month]);
    await globalFlag("ai.budget.monthlyCapMicros", 1_000_000); // US$1
    await globalFlag("ai.publicHelp.dailyCapCredits", 50); // US$0.50 a day
    try {
      await setSpend(850_000);
      await sql(
        `INSERT INTO ai_platform_budget_alerts (id, month, threshold, sent_at)
         VALUES (?, ?, 80, now())`,
        [randomUUID(), month],
      );
      const under = await reading();
      expect(under).toMatchObject({
        month,
        capMicros: 1_000_000,
        reached: false,
        alertsSent: [80],
        publicDailyCapMicros: 500_000,
      });
      // Other suites' calls can add to the global total meanwhile: at least what was set.
      expect(under.spendMicros).toBeGreaterThanOrEqual(850_000);
      expect(under.percent).toBe(budgetPercent(under.spendMicros, 1_000_000));
      expect(under.publicTodayMicros).toBeGreaterThanOrEqual(0);
      // Money only: no academy, member or question.
      expect(JSON.stringify(under)).not.toMatch(/ten_|usr_|ath_/);

      await setSpend(1_000_000);
      expect(await reading()).toMatchObject({ reached: true });
      expect((await reading()).percent).toBeGreaterThanOrEqual(100);

      // No ceiling (the development default): no percent, never reached.
      await globalFlag("ai.budget.monthlyCapMicros", null);
      expect(await reading()).toMatchObject({ capMicros: 0, percent: null, reached: false });
    } finally {
      await globalFlag("ai.budget.monthlyCapMicros", null);
      await globalFlag("ai.publicHelp.dailyCapCredits", null);
      await sql("DELETE FROM ai_platform_budget_alerts WHERE month = ?", [month]);
    }
  });

  it("budgetPercent: whole percent rounded down; null with no ceiling", () => {
    expect(budgetPercent(799_999, 1_000_000)).toBe(79);
    expect(budgetPercent(1_000_000, 1_000_000)).toBe(100);
    expect(budgetPercent(1_500_000, 1_000_000)).toBe(150);
    expect(budgetPercent(10 ** 9, 0)).toBeNull();
  });
});
