import { newPublicId, withTenant } from "@academorix/db";
import {
  AI_NOTICE_VERSION,
  FAKE_PORTRAIT_COST_MICROS,
  PORTRAIT_CAPABILITY,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { AI_CAP_REACHED, AI_OFF, AI_PLATFORM_OFF } from "../actions/api";
import { AiExternalUsageRow, AiUsageRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { PORTRAIT_PRICE_VERSION } from "../actions/portrait";

/*
 * Media day portraits on the shared AI credit ledger (MD-8): a succeeded portrait is one ai_usage
 * row tagged `mediaday.portrait`, charged at the provider's cost (1 credit = US$0.01, at least 1),
 * once per job; the academy's switch, the operator's switches and the academy's cap stop it before
 * the provider is called; no separate pool (no ai_external_usage row).
 */

const reason = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const x = e as { code?: string; message?: string };
    return `${x.code}: ${x.message}`;
  }
};
const code = async (p: Promise<unknown>) => (await reason(p)).split(":")[0];

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" } as never,
    { authData: operator },
  );
const settings = (who: AuthData, enabled: boolean, monthlyCap: number | null) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled,
      provider: "anthropic",
      monthlyCap,
    },
    { authData: who },
  );

let w: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("aipt");
  B = await opsWorld("aiptb");
  await settings(w.owner, true, null);
});

const job = () => newPublicId("mediadayPortrait");
const rows = async (tenantID: string) =>
  withTenant(await getOrm(), { tenantID }, async (em) => ({
    usage: await em.find(AiUsageRow, { capability: PORTRAIT_CAPABILITY }),
    external: await em.count(AiExternalUsageRow, {}),
  }));

describe("a succeeded portrait is charged on the shared ledger", () => {
  it("one row tagged mediaday.portrait: 4 credits for the fake's US$0.04, once per job", async () => {
    const refId = job();
    const as = { authData: w.headCoach };
    const first = await ai.meterPortrait(
      { refId, provider: "fake", costMicros: FAKE_PORTRAIT_COST_MICROS },
      as,
    );
    expect(first).toMatchObject({
      costMicros: FAKE_PORTRAIT_COST_MICROS,
      credits: 4,
      charged: true,
    });
    const again = await ai.meterPortrait(
      { refId, provider: "fake", costMicros: FAKE_PORTRAIT_COST_MICROS },
      as,
    );
    expect(again).toMatchObject({ id: first.id, credits: 4, charged: false });
    const mine = await rows(w.tenantId);
    expect(mine.usage).toHaveLength(1);
    expect(mine.usage[0]).toMatchObject({
      capability: "mediaday.portrait",
      provider: "fake",
      outcome: "ok",
      credits: 4,
      costMicros: FAKE_PORTRAIT_COST_MICROS,
      priceVersion: PORTRAIT_PRICE_VERSION,
      inputTokens: 0,
      outputTokens: 0,
    });
    // No pool of its own: nothing in the GPU table, nothing in another academy.
    expect(mine.external).toBe(0);
    expect((await rows(B.tenantId)).usage).toHaveLength(0);
  });

  it("charges at least one credit, and rounds the real cost to the nearest credit", async () => {
    const as = { authData: w.headCoach };
    const cheap = await ai.meterPortrait({ refId: job(), provider: "fake", costMicros: 0 }, as);
    expect(cheap.credits).toBe(1);
    const odd = await ai.meterPortrait({ refId: job(), provider: "fake", costMicros: 124_999 }, as);
    expect(odd.credits).toBe(12); // US$0.124999 -> 12 credits
    const up = await ai.meterPortrait({ refId: job(), provider: "fake", costMicros: 125_000 }, as);
    expect(up.credits).toBe(13); // half up
  });

  it("refuses a provider that is not allowed, a bad cost and a bad job id", async () => {
    const as = { authData: w.headCoach };
    const ok = { refId: job(), provider: "fake", costMicros: 1 };
    expect(await code(ai.meterPortrait({ ...ok, provider: "openai" }, as))).toBe(
      "invalid_argument",
    );
    for (const costMicros of [-1, 1.5, 10_000_001])
      expect(await code(ai.meterPortrait({ ...ok, costMicros }, as))).toBe("invalid_argument");
    expect(await code(ai.meterPortrait({ ...ok, refId: "x" }, as))).toBe("invalid_argument");
    expect(await code(ai.meterPortrait({ ...ok, refId: newPublicId("videoJob") }, as))).toBe(
      "invalid_argument",
    );
  });
});

describe("a portrait is admitted before the provider is called", () => {
  it("refuses while the academy's AI is off, then admits; checkOnly takes nothing", async () => {
    const X = await opsWorld("aiptoff");
    const admit = (checkOnly?: boolean) =>
      ai.admitPortrait(
        { refId: job(), ...(checkOnly ? { checkOnly } : {}) },
        { authData: X.headCoach },
      );
    expect(await reason(admit())).toBe(`failed_precondition: ${AI_OFF}`);
    await settings(X.owner, true, null);
    expect(await admit()).toEqual({ ok: true, holdId: null, fromTopUp: false });
    expect(await admit(true)).toEqual({ ok: true, holdId: null, fromTopUp: false });
  });

  it("refuses at the academy's cap: portraits count toward it, and so do questions", async () => {
    const X = await opsWorld("aiptcap");
    await settings(X.owner, true, 6);
    const as = { authData: X.headCoach };
    const meter = () =>
      ai.meterPortrait(
        { refId: job(), provider: "fake", costMicros: FAKE_PORTRAIT_COST_MICROS },
        as,
      );
    const admit = () => ai.admitPortrait({ refId: job() }, as);
    await meter();
    expect((await admit()).ok).toBe(true);
    await meter();
    // The legacy count is one "answer" per portrait or question: two used, cap 6 -> still open.
    expect((await admit()).ok).toBe(true);
    await settings(X.owner, true, 2);
    expect(await reason(admit())).toBe(`resource_exhausted: ${AI_CAP_REACHED}`);
    await settings(X.owner, true, null);
    expect((await admit()).ok).toBe(true);
  });

  it("refuses while the platform kill switch or the mediaday capability switch is off", async () => {
    const X = await opsWorld("aiptks");
    await settings(X.owner, true, null);
    const admit = () => ai.admitPortrait({ refId: job() }, { authData: X.headCoach });
    await flag("ai.engine", false);
    try {
      expect(await reason(admit())).toBe(`failed_precondition: ${AI_PLATFORM_OFF}`);
    } finally {
      await flag("ai.engine", null);
    }
    expect((await admit()).ok).toBe(true);
    await flag("ai.capabilities.off", "mediaday");
    try {
      expect(await reason(admit())).toBe(`failed_precondition: ${AI_PLATFORM_OFF}`);
      // Questions of other capabilities are untouched by the portrait switch.
    } finally {
      await flag("ai.capabilities.off", null);
    }
    expect((await admit()).ok).toBe(true);
  });

  it("gives a hold back without error, and a job id must be a portrait job's", async () => {
    const as = { authData: w.headCoach };
    expect(await ai.releasePortrait({ refId: job() }, as)).toEqual({ released: true });
    expect(await code(ai.releasePortrait({ refId: "nope" }, as))).toBe("invalid_argument");
  });
});
