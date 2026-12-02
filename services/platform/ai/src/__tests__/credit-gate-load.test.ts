import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { getOrm } from "../database/orm";
import { athleteDataGateForFile } from "./test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * Load test of the credits gate (A1, ACA-2268): many members and many academies asking at once,
 * through the real engine with the fake provider (no provider is called, nothing is spent). It
 * proves, under concurrency, what credit-gate.test.ts proves one call at a time: the
 * (tenant, month) lock never lets two questions spend the same credit, a member cap holds, every
 * refusal is the pause (`resource_exhausted`) and never an error, no hold is left behind, and one
 * academy's lock never waits on another's. Each run prints its counts and timings (numbers only).
 *
 * Sizes stay under the rate limits (20 calls a minute per member, 600 an hour per academy):
 * each member asks at most a few times.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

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
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: t.tenantId,
      key: "ai.credits.tokenPriced",
      value: true,
      reason: "test",
    },
    { authData: operator },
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
async function seed(A: Academy, credits: number) {
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO ai_usage (id, tenant_id, user_id, capability, provider, model, input_tokens,
                             output_tokens, redactions, context_records, outcome, created_at,
                             credits, cost_micros, price_version)
       VALUES (gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?,
               'coach.brief', 'anthropic', 'seed', 0, 0, 0, 0, 'ok', now(), ?, ?, 'seed')`,
      [randomUUID(), credits, credits * 10_000],
    ),
  );
}

async function ledger(A: Academy) {
  const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute<{ holds: string; charged: string; credits: string }[]>(
      `SELECT (SELECT COUNT(*) FROM ai_credit_holds)::text AS holds,
              (SELECT COUNT(*) FROM ai_usage WHERE model <> 'seed' AND outcome = 'ok')::text AS charged,
              (SELECT COALESCE(SUM(credits), 0) FROM ai_usage)::text AS credits`,
    ),
  );
  return {
    holds: Number(rows[0]!.holds),
    charged: Number(rows[0]!.charged),
    credits: Number(rows[0]!.credits),
  };
}

/** Runs the calls at once; outcome codes and per-call milliseconds. */
async function burst(calls: (() => Promise<unknown>)[]) {
  const started = performance.now();
  const results = await Promise.allSettled(
    calls.map(async (call) => {
      const t0 = performance.now();
      try {
        await call();
        return { code: "ok", ms: performance.now() - t0 };
      } catch (e) {
        return { code: (e as { code?: string }).code ?? "thrown", ms: performance.now() - t0 };
      }
    }),
  );
  const out = results.map((r) => (r.status === "fulfilled" ? r.value : { code: "thrown", ms: 0 }));
  const ms = out.map((o) => o.ms).sort((a, b) => a - b);
  const pct = (p: number) => Math.round(ms[Math.min(ms.length - 1, Math.floor(p * ms.length))]!);
  const codes: Record<string, number> = {};
  for (const o of out) codes[o.code] = (codes[o.code] ?? 0) + 1;
  return {
    codes,
    p50: pct(0.5),
    p95: pct(0.95),
    totalMs: Math.round(performance.now() - started),
  };
}

describe("credits gate under load (fake provider)", () => {
  it("120 questions from 40 members race for the last 30 credits: exactly 30 answer, the rest pause", async () => {
    const A = await academy("aiload1");
    await seed(A, 970);
    const members = Array.from({ length: 40 }, () => A.as("coach"));
    const r = await burst(members.flatMap((m) => [0, 1, 2].map(() => () => gen(m))));
    console.info("[ai-load] one academy, 120 calls, 30 credits left", r);
    expect(r.codes).toEqual({ ok: 30, resource_exhausted: 90 });
    expect(await ledger(A)).toEqual({ holds: 0, charged: 30, credits: 1_000 });
    expect((await ai.academyAiCredits({ authData: A.owner })).used).toBe(1_000);
  }, 180_000);

  it("a member cap holds under a burst from that member while others in the academy go on", async () => {
    const A = await academy("aiload2");
    const capped = A.as("coach");
    await ai.setMemberAiCap(
      { idempotencyKey: idem(), userId: capped.userID, cap: 3 },
      { authData: A.owner },
    );
    const others = Array.from({ length: 10 }, () => A.as("coach"));
    const r = await burst([
      ...Array.from({ length: 12 }, () => () => gen(capped)),
      ...others.map((m) => () => gen(m)),
    ]);
    console.info("[ai-load] member cap 3, 12 calls from them + 10 from others", r);
    expect(r.codes).toEqual({ ok: 13, resource_exhausted: 9 });
    expect((await ai.myAiCredits({ authData: capped })).used).toBe(3);
    expect((await ledger(A)).holds).toBe(0);
  }, 180_000);

  it("six academies at once: every call answers, each academy charged its own, no lock waits on another", async () => {
    const academies = await Promise.all(
      Array.from({ length: 6 }, (_, i) => academy(`aiload3${i}`)),
    );
    const perAcademy = 15;
    const r = await burst(
      academies.flatMap((A) =>
        Array.from({ length: perAcademy }, () => {
          const m = A.as("coach");
          return () => gen(m);
        }),
      ),
    );
    console.info("[ai-load] six academies x 15 calls", r);
    expect(r.codes).toEqual({ ok: academies.length * perAcademy });
    for (const A of academies)
      expect(await ledger(A)).toEqual({ holds: 0, charged: perAcademy, credits: perAcademy });
  }, 240_000);
});
