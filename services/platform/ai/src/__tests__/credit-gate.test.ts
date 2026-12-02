import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION, aiCreditResetsAt } from "@academorix/domain";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, config, support, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { bufferedStepSocket, remoteModel } from "#lib/ai/remote-model";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { AI_CAP_REACHED, AI_PLATFORM_OFF } from "../modules/ai/actions/api.action";
import { resetDay } from "../modules/credits/functions/credits.function";
import { AiCreditAlertRow, AiUsageRow } from "../database/entities/entities";
import {
  MEMBER_CAPS_NEED_TOKEN_PRICING,
  spendTotals,
} from "../modules/credits/actions/credits-api.action";
import { getOrm } from "../database/orm";
import { athleteDataGateForFile } from "./test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * The credits ledger's gate (ADR 0038 §6–§9), through the real engine with the fake provider:
 * member cap → academy cap → plan allowance → top-ups under the (tenant, month) lock; top-ups
 * never lift a cap; parallel turns never spend the same last credit; the pause line says who can
 * add credits and when they reset; the 80% / 100% alerts go out once per month; the member-cap
 * route is owner-only, idempotent and audited; the operator's per-capability switch. Every
 * academy turns `ai.credits.tokenPriced` on for itself (tenant layer), so other test files keep
 * the legacy count; the flag-off academy proves that path is unchanged while the cost and credit
 * columns are still written.
 *
 * A fake-engine answer is a few tokens, so each question costs 1 credit (the minimum).
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const tenantFlag = (tenantId: string, key: string, value: boolean | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const urls = {
  successUrl: "https://app.academorix.test/settings/billing?done=1",
  cancelUrl: "https://app.academorix.test/settings/billing?done=0",
};

async function academy(
  tag: string,
  opts: { tokenPriced?: boolean; plan?: "starter" | "pro" } = { tokenPriced: true },
) {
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
  // Pro: 1,000 Sidekick credits a month (owner decision 2026-11-12), the figure these tests seed to.
  await tenancy.setAcademyPlan({ plan: opts.plan ?? "pro", status: "active" }, { authData: owner });
  await settings(owner);
  if (opts.tokenPriced) await tenantFlag(t.tenantId, "ai.credits.tokenPriced", true);
  return { ...t, owner, coach: as("coach"), as };
}
type Academy = Awaited<ReturnType<typeof academy>>;

const settings = (who: AuthData, monthlyCap: number | null = null) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap,
    },
    { authData: who },
  );

const gen = (who: AuthData, capability = "coach.brief") =>
  ai.generate({ capability, system: "Be brief.", prompt: "Summarise the week" }, { authData: who });

/** Charged usage this month, written directly (one row of `credits`) to keep the test fast. */
async function seed(A: Academy, credits: number, userId: string | null = null) {
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO ai_usage (id, tenant_id, user_id, capability, provider, model, input_tokens,
                             output_tokens, redactions, context_records, outcome, created_at,
                             credits, cost_micros, price_version)
       VALUES (gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?,
               'coach.brief', 'anthropic', 'seed', 0, 0, 0, 0, 'ok', now(), ?, ?, 'seed')`,
      [userId ? fromPublicId("user", userId) : randomUUID(), credits, credits * 10_000],
    ),
  );
}

async function buyTopUp(A: Academy) {
  await tenancy.subscribeAcademyPlan(
    { idempotencyKey: idem(), plan: "starter", interval: "month", ...urls },
    { authData: A.owner },
  );
  await tenancy.buyAiTopUp(
    { idempotencyKey: idem(), pack: "ai_100", ...urls },
    { authData: A.owner },
  );
}

const resets = resetDay(aiCreditResetsAt());

describe("credit gate order (member cap → academy cap → allowance → top-ups)", () => {
  let M: Academy;
  beforeAll(async () => {
    M = await academy("aicgm");
  });

  it("a member at their own cap is paused with their number and the reset date; others go on", async () => {
    await ai.setMemberAiCap(
      { idempotencyKey: idem(), userId: M.coach.userID, cap: 5 },
      { authData: M.owner },
    );
    await seed(M, 5, M.coach.userID);
    await expect(gen(M.coach)).rejects.toMatchObject({
      code: "resource_exhausted",
      message: `You've used your 5 AI credits for this month. They reset on ${resets}.`,
    });
    const other = M.as("coach");
    await expect(gen(other)).resolves.toMatchObject({ aiGenerated: true, credits: 1 });
    expect(await ai.myAiCredits({ authData: M.coach })).toMatchObject({
      tokenPriced: true,
      used: 5,
      remaining: 0,
      cap: 5,
      allowance: 5,
      nearCap: true,
    });
  });

  it("top-ups never lift a member cap", async () => {
    await buyTopUp(M);
    await expect(gen(M.coach)).rejects.toMatchObject({ code: "resource_exhausted" });
    // Raising the member's cap does.
    await ai.setMemberAiCap(
      { idempotencyKey: idem(), userId: M.coach.userID, cap: 6 },
      { authData: M.owner },
    );
    await expect(gen(M.coach)).resolves.toMatchObject({ credits: 1 });
  });

  it("the academy's own cap stops everyone before the plan allowance, top-ups or not", async () => {
    const used = (await ai.academyAiCredits({ authData: M.owner })).used;
    await settings(M.owner, used);
    await expect(gen(M.as("coach"))).rejects.toMatchObject({
      code: "resource_exhausted",
      message: expect.stringContaining("reached its own AI credit limit"),
    });
    await settings(M.owner, null);
  });
});

describe("plan allowance, then top-ups, then pause", () => {
  it("at the allowance AI pauses with who can add credits; a top-up pays the next question", async () => {
    const P = await academy("aicgp");
    await seed(P, 1_000);
    await expect(gen(P.coach)).rejects.toMatchObject({
      code: "resource_exhausted",
      message: `This academy's AI credits for this month are used up. They reset on ${resets}; an owner can add credits in Billing.`,
    });
    await buyTopUp(P);
    const r = await gen(P.coach);
    expect(r.credits).toBe(1);
    // The old 100-answer pack became 250 credits (2.5 per answer) when token pricing read it.
    // Read in credits: a read without token pricing counts answer packs only (none left here).
    expect(
      (await tenancy.aiTopUpBalance({ tokenPriced: true }, { authData: P.owner })).remaining,
    ).toBe(249);
    expect((await tenancy.aiTopUpBalance({}, { authData: P.owner })).remaining).toBe(0);
    const row = await withTenant(await getOrm(), { tenantID: P.tenantId }, (em) =>
      em.findOneOrFail(AiUsageRow, { id: r.id }),
    );
    expect(row).toMatchObject({ credits: 1, source: "top_up" });
    expect(row.costMicros).toBeGreaterThan(0);
    expect(row.priceVersion).toMatch(/\S/);
    // The academy's own cap still stops it.
    await settings(P.owner, 1_001);
    await expect(gen(P.coach)).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("parallel questions under the lock never spend the same last credit twice", async () => {
    const L = await academy("aicgl");
    await seed(L, 999);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => gen(L.as("coach"))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.flatMap((r) =>
      r.status === "rejected" ? [(r.reason as { code?: string }).code] : [],
    );
    expect(refused).toEqual(Array.from({ length: 5 }, () => "resource_exhausted"));
    expect((await ai.academyAiCredits({ authData: L.owner })).used).toBe(1_000);
    // No hold is left behind.
    const holds = await withTenant(await getOrm(), { tenantID: L.tenantId }, (em) =>
      em.execute<{ n: string }[]>("SELECT COUNT(*)::text AS n FROM ai_credit_holds"),
    );
    expect(Number(holds[0]!.n)).toBe(0);
  });
});

describe("80% / 100% alerts (once per month, numbers only)", () => {
  it("sends 80% once, then 100% once, keyed by (tenant, month, threshold)", async () => {
    const A = await academy("aicga");
    await settings(A.owner, 10); // the month's credits = min(own cap 10, allowance 1,000)
    await seed(A, 7);
    const alerts = async () =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.find(AiCreditAlertRow, {}, { orderBy: { threshold: "asc" } }),
      );
    await gen(A.coach); // 8 of 10
    expect((await alerts()).map((r) => r.threshold)).toEqual([80]);
    await gen(A.coach); // 9 of 10: no second 80%
    expect((await alerts()).map((r) => r.threshold)).toEqual([80]);
    await gen(A.coach); // 10 of 10
    expect((await alerts()).map((r) => r.threshold)).toEqual([80, 100]);
    await expect(gen(A.coach)).rejects.toMatchObject({ code: "resource_exhausted" });
    expect(await alerts()).toHaveLength(2);
  });
});

describe("member caps route (owner-only, idempotent, audited)", () => {
  it("only settings.tenant.edit may set a cap; values are validated; a replay answers the same", async () => {
    const C = await academy("aicgc");
    await expect(
      ai.setMemberAiCap(
        { idempotencyKey: idem(), userId: C.coach.userID, cap: 3 },
        { authData: C.coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      ai.setMemberAiCap(
        { idempotencyKey: idem(), userId: "not-a-user", cap: 3 },
        { authData: C.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      ai.setMemberAiCap(
        { idempotencyKey: idem(), userId: C.coach.userID, cap: -1 },
        { authData: C.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(ai.academyAiCredits({ authData: C.coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
    const key = idem();
    const first = await ai.setMemberAiCap(
      { idempotencyKey: key, userId: C.coach.userID, cap: 3 },
      { authData: C.owner },
    );
    const again = await ai.setMemberAiCap(
      { idempotencyKey: key, userId: C.coach.userID, cap: 3 },
      { authData: C.owner },
    );
    expect(again).toEqual(first);
    expect((await ai.myAiCredits({ authData: C.coach })).cap).toBe(3);
    // Back to the academy's cap (150 by default).
    await ai.setMemberAiCap(
      { idempotencyKey: idem(), userId: C.coach.userID, cap: null },
      { authData: C.owner },
    );
    expect((await ai.myAiCredits({ authData: C.coach })).cap).toBe(150);
  });
});

describe("ai.credits.tokenPriced off (the default)", () => {
  it("the legacy one-credit-per-answer count stays the gate; cost and credits are still recorded", async () => {
    const F = await academy("aicgf", { tokenPriced: false, plan: "starter" });
    const r = await gen(F.coach);
    const row = await withTenant(await getOrm(), { tenantID: F.tenantId }, (em) =>
      em.findOneOrFail(AiUsageRow, { id: r.id }),
    );
    expect(row).toMatchObject({ credits: 1, source: "plan" });
    expect(row.costMicros).toBeGreaterThan(0);
    expect(row.priceVersion).toMatch(/\S/);
    // Legacy: 99 more answered calls make 100 (Starter's legacy allowance), credits or not.
    await withTenant(await getOrm(), { tenantID: F.tenantId }, (em) =>
      em.execute(
        `INSERT INTO ai_usage (id, tenant_id, user_id, capability, provider, model, input_tokens,
                               output_tokens, redactions, context_records, outcome, created_at)
         SELECT gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid,
                gen_random_uuid(), 'coach.brief', 'fake', 'fake', 0, 0, 0, 0, 'ok', now()
           FROM generate_series(1, 99)`,
      ),
    );
    await expect(gen(F.coach)).rejects.toMatchObject({
      code: "resource_exhausted",
      message: AI_CAP_REACHED,
    });
    // Nothing of the new ledger acts: no member caps, no holds, no alerts, no turn credits.
    await expect(
      ai.setMemberAiCap(
        { idempotencyKey: idem(), userId: F.coach.userID, cap: 3 },
        { authData: F.owner },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: MEMBER_CAPS_NEED_TOKEN_PRICING,
    });
    expect(await ai.turnCredits({ callIds: [r.id] }, { authData: F.coach })).toEqual({
      tokenPriced: false,
      credits: null,
      remaining: null,
      allowance: null,
      nearCap: false,
    });
    expect(await ai.myAiCredits({ authData: F.coach })).toMatchObject({
      tokenPriced: false,
      cap: null,
    });
    const leftovers = await withTenant(await getOrm(), { tenantID: F.tenantId }, (em) =>
      em.execute<{ holds: string; alerts: string }[]>(
        `SELECT (SELECT COUNT(*) FROM ai_credit_holds)::text AS holds,
                (SELECT COUNT(*) FROM ai_credit_alerts)::text AS alerts`,
      ),
    );
    expect(leftovers[0]).toEqual({ holds: "0", alerts: "0" });
  });
});

describe("a side task folds into its question (GenerateRequest.turnId)", () => {
  /** One records step of a question, through the real step endpoint. */
  const step = async (who: AuthData, turnId: string) => {
    const model = remoteModel({
      open: async () => bufferedStepSocket((req) => ai.stepOnce(req, { authData: who })),
      capability: "assistant.chat",
      turnId,
    });
    const res = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "What is on this week?" }] }],
    } as never);
    const reader = res.stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.type === "error") throw value.error;
    }
  };
  const classify = (who: AuthData, turnId?: string) =>
    ai.generate(
      {
        capability: "assistant.classify",
        system: "One word.",
        prompt: "How do I add a coach?",
        maxOutputTokens: 64,
        ...(turnId ? { turnId } : {}),
      },
      { authData: who },
    );
  const turnRows = async (A: Academy, turnId: string) =>
    withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(AiUsageRow, { turnId }, { orderBy: { step: "asc" } }),
    );

  it("token-priced: a classified question costs what an unclassified one costs", async () => {
    const T = await academy("aicgk");
    const plain = randomUUID();
    await step(T.coach, plain);
    const classified = randomUUID();
    const c = await classify(T.coach, classified);
    await step(T.coach, classified);
    const sum = (rows: readonly { credits?: number | null }[]) =>
      rows.reduce((n, r) => n + (r.credits ?? 0), 0);
    const p = await turnRows(T, plain);
    const k = await turnRows(T, classified);
    expect(k.map((r) => r.step)).toEqual([0, 1]);
    expect(k[0]!.id).toBe(c.id);
    expect(sum(k)).toBe(sum(p));
  });

  it("legacy count: the classifier is no credit of its own", async () => {
    const F = await academy("aicgl", { tokenPriced: false });
    const turnId = randomUUID();
    await classify(F.coach, turnId);
    await step(F.coach, turnId);
    const credits = await withTenant(await getOrm(), { tenantID: F.tenantId }, (em) =>
      em.execute<{ n: string }[]>(
        "SELECT COUNT(*)::text AS n FROM ai_usage WHERE outcome = 'ok' AND (step IS NULL OR step = 1)",
      ),
    );
    expect(credits[0]!.n).toBe("1");
  });

  it("refuses a turnId that is not a question id", async () => {
    await expect(classify((await academy("aicgx")).coach, "nope")).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });
});

describe("per-capability switch (ai.capabilities.off)", () => {
  it("empty (the default): every capability runs; listed: refused in generate and in step, others run", async () => {
    const S = await academy("aicgs", { tokenPriced: false });
    await expect(gen(S.coach)).resolves.toMatchObject({ aiGenerated: true });
    await tenantFlag(S.tenantId, "ai.capabilities.off", "coach");
    await expect(gen(S.coach)).rejects.toMatchObject({
      code: "failed_precondition",
      message: AI_PLATFORM_OFF,
    });
    const step = await ai.stepOnce(
      // The switch is checked first: the call body is never read.
      { t: "step", capability: "coach.chat", turnId: randomUUID(), step: 1, call: "{}" } as never,
      { authData: S.coach },
    );
    expect(step.frames).toEqual([
      { t: "error", code: "failed_precondition", message: AI_PLATFORM_OFF },
    ]);
    await expect(gen(S.coach, "family.weekly")).resolves.toMatchObject({ aiGenerated: true });
    await tenantFlag(S.tenantId, "ai.capabilities.off", null);
    await expect(gen(S.coach)).resolves.toMatchObject({ aiGenerated: true });
  });
});

describe("operator spend (operators only)", () => {
  it("refuses members and answers operators with credits and provider cost per academy", async () => {
    const O = await academy("aicgo");
    await gen(O.coach);
    // Served by support (a tenant service answers an operator not_found outside a session).
    await expect(support.operatorAiSpend({}, { authData: O.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    const noFactor = authAs({ tenantID: null, name: "Op", operator: true });
    await expect(support.operatorAiSpend({}, { authData: noFactor })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // The internal endpoint re-checks: a member is refused there too.
    await expect(ai.aiOperatorSpend({}, { authData: O.owner })).rejects.toMatchObject({
      code: "permission_denied",
    });
    const spend = await support.operatorAiSpend({ months: 1 }, { authData: operator });
    const mine = spend.rows.find((r) => r.tenantId === O.tenantId);
    expect(mine).toMatchObject({ credits: 1, calls: 1 });
    expect(mine!.costMicros).toBeGreaterThan(0);
    expect(JSON.stringify(spend)).not.toContain("usr_");

    // ACA-2268 piece 5: the month totals match the breakdown, which names no academy.
    const month = spend.months[0]!;
    const total = spend.totals.find((t) => t.month === month)!;
    const lines = spend.breakdown.filter((b) => b.month === month && b.bucket === "academy");
    const sum = (k: "calls" | "credits" | "costMicros") => lines.reduce((n, b) => n + b[k], 0);
    expect(total).toMatchObject({
      calls: sum("calls"),
      credits: sum("credits"),
      costMicros: sum("costMicros"),
    });
    expect(total.credits).toBeGreaterThanOrEqual(1);
    expect(total.costPerCreditMicros).toBe(Math.round(total.costMicros / total.credits));
    expect(lines.every((b) => b.provider !== "" && b.capability !== "")).toBe(true);
    expect(lines.some((b) => b.model !== null && b.inputTokens > 0)).toBe(true);
    expect(JSON.stringify(spend.breakdown)).not.toContain(O.tenantId);
  });
});

describe("spendTotals (ACA-2268 piece 5)", () => {
  const line = (bucket: string, credits: number, costMicros: number, month = "2026-11") => ({
    month,
    bucket,
    provider: "anthropic",
    model: "m",
    capability: "coach.chat",
    calls: 1,
    credits,
    costMicros,
    inputTokens: 10,
    outputTokens: 5,
  });

  it("keeps platform calls apart and rounds the cost of one credit", () => {
    const [nov, oct] = spendTotals(
      ["2026-11", "2026-10"],
      [line("academy", 3, 1000), line("academy", 0, 1), line("operator", 0, 500)],
    );
    expect(nov).toEqual({
      month: "2026-11",
      calls: 2,
      credits: 3,
      costMicros: 1001,
      costPerCreditMicros: 334,
      platformCostMicros: 500,
    });
    // A month with no credit charged has no cost per credit.
    expect(oct).toEqual({
      month: "2026-10",
      calls: 0,
      credits: 0,
      costMicros: 0,
      costPerCreditMicros: null,
      platformCostMicros: 0,
    });
  });
});
