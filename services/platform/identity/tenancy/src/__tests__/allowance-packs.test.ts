import { randomBytes } from "node:crypto";

import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config, tenancy } from "~encore/clients";

import { signStripePayload } from "@academorix/backend-kit/stripe-signature";
import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { handleBillingWebhook } from "../modules/billing/actions/billing.action";
import { topUpSessionForm } from "../modules/billing/services/billing-provider.service";
import { getOrm } from "../database/orm";
import { VIDEO_PACKS_OFF } from "../modules/tenancy/actions/video-top-ups.action";

/*
 * The two allowances' packs (owner decision 2026-11-12, AI-OWNER-DECISIONS items 3 and 7):
 * Sidekick credit packs (500 / 2,000 / 10,000 at AED 49 / 169 / 699) replace the old answer packs
 * only with `billing.packs.sidekick` and `ai.credits.tokenPriced` on; Video Analytics packs (1 / 5
 * / 20 videos at AED 29 / 119 / 399) only with `billing.packs.video`. Old answer packs convert once
 * at 2.5 credits per answer when token pricing reads them, never otherwise. Video spends are per
 * job and given back once. Another academy sees none of it.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret
const urls = {
  successUrl: "https://app.academorix.test/settings/ai?topup=done",
  cancelUrl: "https://app.academorix.test/settings/ai?topup=cancelled",
};

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (tenantId: string, key: string, value: boolean) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Packs ${label}`,
    slug: testSlug(label),
    name: `Packs ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "starter", status: "trialing" }, { authData: owner });
  await tenancy.subscribeAcademyPlan(
    { idempotencyKey: idem(), plan: "starter", interval: "month", ...urls },
    { authData: owner },
  );
  return { ...t, owner, coach };
}
type Academy = Awaited<ReturnType<typeof academy>>;

const billing = (A: Academy) => tenancy.academyBilling({ authData: A.owner });
const buyCredits = (A: Academy, pack: string, key = idem()) =>
  tenancy.buyAiTopUp({ idempotencyKey: key, pack, ...urls }, { authData: A.owner });
const buyVideos = (who: AuthData, pack: string, key = idem()) =>
  tenancy.buyVideoTopUp({ idempotencyKey: key, pack, ...urls }, { authData: who });
const videosLeft = async (A: Academy) =>
  (await tenancy.videoTopUpBalanceOf({ authData: A.owner })).remaining;

/** An old answer pack, as bought before (100 answers, `used` of them spent). */
async function answerPack(A: Academy, used: number) {
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO ai_credit_top_ups
         (tenant_id, pack, credits, used, amount_minor, currency, source_ref, purchased_at, expires_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'ai_100', 100, ?, 5900,
               'AED', ?, now(), now() + interval '6 months')`,
      [used, `cs_test_old_${idem()}`],
    ),
  );
}

function sessionEvent(object: Record<string, unknown>) {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    type: "checkout.session.completed",
    created: Math.floor(Date.now() / 1000),
    data: { object: { object: "checkout.session", ...object } },
  });
  return handleBillingWebhook(body, signStripePayload(body, SECRET), SECRET);
}

async function customerOf(tenantId: string) {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ customer_ref: string }[]>(`SELECT customer_ref FROM tenant_subscriptions`),
  );
  return rows[0]!.customer_ref;
}

describe("flags off (the default)", () => {
  let F: Academy;
  beforeAll(async () => {
    F = await academy("apf");
  });

  it("the old answer packs stay on sale; no Sidekick or video pack is offered or sold", async () => {
    const b = await billing(F);
    expect(b.aiTopUps.packs.map((p) => p.id)).toEqual(["ai_100", "ai_500", "ai_2000"]);
    expect(b.videoTopUps).toEqual({ remaining: 0, nextExpiresAt: null, packs: [] });
    await expect(buyCredits(F, "sidekick_500")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(buyVideos(F.owner, "video_10h")).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_PACKS_OFF,
    });
  });

  it("an old answer pack is never converted while token pricing is off", async () => {
    await answerPack(F, 40);
    expect((await tenancy.aiTopUpBalance({}, { authData: F.owner })).remaining).toBe(60);
    expect((await billing(F)).aiTopUps.remaining).toBe(60);
    await tenancy.consumeAiTopUp({ count: 1 }, { authData: F.coach });
    expect((await tenancy.aiTopUpBalance({}, { authData: F.owner })).remaining).toBe(59);
  });

  it("the Sidekick pack switch alone (token pricing off) changes nothing", async () => {
    await flag(F.tenantId, "billing.packs.sidekick", true);
    expect((await billing(F)).aiTopUps.packs.map((p) => p.id)).toEqual([
      "ai_100",
      "ai_500",
      "ai_2000",
    ]);
  });
});

describe("Sidekick packs (billing.packs.sidekick + ai.credits.tokenPriced)", () => {
  let S: Academy;
  beforeAll(async () => {
    S = await academy("aps");
    await flag(S.tenantId, "ai.credits.tokenPriced", true);
    await flag(S.tenantId, "billing.packs.sidekick", true);
  });

  it("offers 500 / 2,000 / 10,000 credits at AED 49 / 169 / 699 instead of the answer packs", async () => {
    expect((await billing(S)).aiTopUps.packs).toEqual([
      { id: "sidekick_500", credits: 500, price: { amountMinor: 4_900, currency: "AED" } },
      { id: "sidekick_2000", credits: 2_000, price: { amountMinor: 16_900, currency: "AED" } },
      { id: "sidekick_10000", credits: 10_000, price: { amountMinor: 69_900, currency: "AED" } },
    ]);
    await expect(buyCredits(S, "ai_100")).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("buying grants the credits once per key", async () => {
    const key = idem();
    expect(await buyCredits(S, "sidekick_500", key)).toMatchObject({
      granted: true,
      aiTopUps: { remaining: 500 },
    });
    await buyCredits(S, "sidekick_500", key);
    expect(
      (await tenancy.aiTopUpBalance({ tokenPriced: true }, { authData: S.owner })).remaining,
    ).toBe(500);
  });

  it("an old answer pack converts once at 2.5 credits per answer left", async () => {
    await answerPack(S, 40); // 60 answers left → 150 credits
    expect(
      (await tenancy.aiTopUpBalance({ tokenPriced: true }, { authData: S.owner })).remaining,
    ).toBe(650);
    // Read again (and through the billing view): converted once, not again.
    expect(
      (await tenancy.aiTopUpBalance({ tokenPriced: true }, { authData: S.owner })).remaining,
    ).toBe(650);
    expect((await billing(S)).aiTopUps.remaining).toBe(650);
    const old = await withTenant(await getOrm(), { tenantID: S.tenantId }, (em) =>
      em.execute<{ credits: number; used: number; legacy_credits: number; legacy_used: number }[]>(
        `SELECT credits, used, legacy_credits, legacy_used FROM ai_credit_top_ups WHERE pack = 'ai_100'`,
      ),
    );
    expect(old).toEqual([{ credits: 150, used: 0, legacy_credits: 100, legacy_used: 40 }]);
    // The Sidekick pack is never converted.
    const sk = await withTenant(await getOrm(), { tenantID: S.tenantId }, (em) =>
      em.execute<{ converted_at: Date | null }[]>(
        `SELECT converted_at FROM ai_credit_top_ups WHERE pack = 'sidekick_500'`,
      ),
    );
    expect(sk.every((r) => r.converted_at === null)).toBe(true);
    // Spending in credits with token pricing on, oldest-expiring first.
    expect(
      await tenancy.consumeAiTopUp({ count: 10, tokenPriced: true }, { authData: S.coach }),
    ).toEqual({ consumed: true, spent: 10 });
  });

  it("a Sidekick pack on Stripe is granted only by the signed webhook for a PAID session, once (day 1)", async () => {
    const K = await academy("apsk");
    await flag(K.tenantId, "ai.credits.tokenPriced", true);
    await flag(K.tenantId, "billing.packs.sidekick", true);
    const left = async () =>
      (await tenancy.aiTopUpBalance({ tokenPriced: true }, { authData: K.owner })).remaining;
    const session = {
      id: `cs_test_${randomBytes(8).toString("hex")}`,
      customer: await customerOf(K.tenantId),
      payment_status: "unpaid",
      amount_total: 16_900,
      currency: "aed",
      metadata: { tenant_id: K.tenantId, kind: "ai_top_up", pack: "sidekick_2000" },
    };
    // Checkout finished but not paid (a delayed method): nothing is granted.
    expect(await sessionEvent(session)).toMatchObject({ status: 200, outcome: "ignored" });
    expect(await left()).toBe(0);
    // Paid: granted once; Stripe's retry of the same session grants nothing more.
    const paid = { ...session, payment_status: "paid" };
    expect(await sessionEvent(paid)).toMatchObject({ status: 200, outcome: "applied" });
    expect(await sessionEvent(paid)).toMatchObject({ status: 200, outcome: "ignored" });
    expect(await left()).toBe(2_000);
    // A bad signature is refused before anything is read.
    const body = JSON.stringify({ id: "evt_x", type: "checkout.session.completed", data: {} });
    expect(await handleBillingWebhook(body, "t=1,v1=bad", SECRET)).toMatchObject({ status: 400 });
    expect(await left()).toBe(2_000);
  });
});

describe("token pricing switched off again after a conversion (a pilot rolled back)", () => {
  let R: Academy;
  const left = async (tokenPriced: boolean) =>
    (await tenancy.aiTopUpBalance(tokenPriced ? { tokenPriced } : {}, { authData: R.owner }))
      .remaining;
  const packs = async () =>
    withTenant(await getOrm(), { tenantID: R.tenantId }, (em) =>
      em.execute<{ pack: string; credits: number; used: number }[]>(
        `SELECT pack, credits, used FROM ai_credit_top_ups ORDER BY pack, credits`,
      ),
    );
  beforeAll(async () => {
    R = await academy("apr");
    await flag(R.tenantId, "ai.credits.tokenPriced", true);
    await flag(R.tenantId, "billing.packs.sidekick", true);
    await answerPack(R, 60); // 40 answers → 100 credits, converted by this token-priced read
    await left(true);
    await buyCredits(R, "sidekick_500");
    await flag(R.tenantId, "ai.credits.tokenPriced", false);
    await flag(R.tenantId, "billing.packs.sidekick", false);
  });

  it("credits are never counted or spent as answers; they wait untouched", async () => {
    expect(await left(false)).toBe(0);
    expect((await billing(R)).aiTopUps.remaining).toBe(0);
    expect(await tenancy.consumeAiTopUp({ count: 1 }, { authData: R.coach })).toEqual({
      consumed: false,
      spent: 0,
    });
    expect(await packs()).toEqual([
      { pack: "ai_100", credits: 100, used: 0 },
      { pack: "sidekick_500", credits: 500, used: 0 },
    ]);
  });

  it("an answer pack bought after the rollback is spent in answers; the credits stay as they were", async () => {
    await answerPack(R, 90); // 10 answers, never converted
    expect(await left(false)).toBe(10);
    expect(await tenancy.consumeAiTopUp({ count: 1 }, { authData: R.coach })).toEqual({
      consumed: true,
      spent: 1,
    });
    expect(await left(false)).toBe(9);
    expect(await packs()).toEqual([
      { pack: "ai_100", credits: 100, used: 0 },
      { pack: "ai_100", credits: 100, used: 91 },
      { pack: "sidekick_500", credits: 500, used: 0 },
    ]);
  });

  it("token pricing back on: the waiting credits count again, and the new pack converts once", async () => {
    await flag(R.tenantId, "ai.credits.tokenPriced", true);
    expect(await left(true)).toBe(100 + 500 + 22); // 9 answers left → 22 credits (rounded down)
  });
});

describe("Video Analytics packs (billing.packs.video)", () => {
  let V: Academy;
  let W: Academy;
  beforeAll(async () => {
    V = await academy("apv");
    W = await academy("apw");
    await flag(V.tenantId, "billing.packs.video", true);
  });

  it("offers one pack, 10 footage hours (5 videos) at AED 269 (D5); billing managers only", async () => {
    expect((await billing(V)).videoTopUps.packs).toEqual([
      { id: "video_10h", videos: 5, price: { amountMinor: 26_900, currency: "AED" } },
    ]);
    await expect(buyVideos(V.coach, "video_10h")).rejects.toMatchObject({
      code: "permission_denied",
    });
    // The retired packs (never sold) are refused.
    await expect(buyVideos(V.owner, "video_5")).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("the fake provider grants at once; the same key grants once", async () => {
    const key = idem();
    expect(await buyVideos(V.owner, "video_10h", key)).toMatchObject({
      checkoutUrl: urls.successUrl,
      granted: true,
      videoTopUps: { remaining: 5 },
    });
    await buyVideos(V.owner, "video_10h", key);
    expect(await videosLeft(V)).toBe(5);
  });

  it("a job's spend is recorded once and given back once", async () => {
    const ref = `vjb_test_${idem().slice(0, 8)}`;
    expect(await tenancy.spendVideoTopUp({ refId: ref, count: 3 }, { authData: V.coach })).toEqual({
      spent: 3,
    });
    // A retried spend for the same job spends nothing more.
    expect(await tenancy.spendVideoTopUp({ refId: ref, count: 3 }, { authData: V.coach })).toEqual({
      spent: 3,
    });
    expect(await videosLeft(V)).toBe(2);
    // Another academy can't give A's job back, nor see A's packs.
    expect(await tenancy.refundVideoTopUp({ refId: ref }, { authData: W.coach })).toEqual({
      refunded: 0,
    });
    expect(await videosLeft(W)).toBe(0);
    expect(await tenancy.refundVideoTopUp({ refId: ref }, { authData: V.coach })).toEqual({
      refunded: 3,
    });
    expect(await tenancy.refundVideoTopUp({ refId: ref }, { authData: V.coach })).toEqual({
      refunded: 0,
    });
    expect(await videosLeft(V)).toBe(5);
    // A short balance spends what is left.
    expect(
      await tenancy.spendVideoTopUp({ refId: `${ref}b`, count: 9 }, { authData: V.coach }),
    ).toEqual({ spent: 5 });
    await tenancy.refundVideoTopUp({ refId: `${ref}b` }, { authData: V.coach });
  });

  it("the signed webhook grants a paid video session once, for its own customer only", async () => {
    const customer = await customerOf(V.tenantId);
    const session = {
      id: `cs_test_${randomBytes(8).toString("hex")}`,
      customer,
      payment_status: "paid",
      amount_total: 26_900,
      currency: "aed",
      metadata: { tenant_id: V.tenantId, kind: "video_top_up", pack: "video_10h" },
    };
    expect(await sessionEvent(session)).toMatchObject({ status: 200, outcome: "applied" });
    expect(await sessionEvent(session)).toMatchObject({ status: 200, outcome: "ignored" });
    expect(await videosLeft(V)).toBe(10);
    // An AI pack id on a video session is ignored; metadata naming W never grants on V's customer.
    expect(
      await sessionEvent({
        ...session,
        id: `cs_test_${randomBytes(8).toString("hex")}`,
        metadata: { ...session.metadata, pack: "ai_100" },
      }),
    ).toMatchObject({ outcome: "ignored" });
    expect(
      await sessionEvent({
        ...session,
        id: `cs_test_${randomBytes(8).toString("hex")}`,
        metadata: { ...session.metadata, tenant_id: W.tenantId },
      }),
    ).toMatchObject({ outcome: "ignored" });
    expect(await videosLeft(W)).toBe(0);
  });

  it("a paid session for a retired pack id is still granted its footage (L3)", async () => {
    const before = await videosLeft(V);
    const session = {
      id: `cs_test_${randomBytes(8).toString("hex")}`,
      customer: await customerOf(V.tenantId),
      payment_status: "paid",
      amount_total: 11_900,
      currency: "aed",
      metadata: { tenant_id: V.tenantId, kind: "video_top_up", pack: "video_5" },
    };
    expect(await sessionEvent(session)).toMatchObject({ status: 200, outcome: "applied" });
    expect(await videosLeft(V)).toBe(before + 5);
    // An id that never existed is still ignored.
    expect(
      await sessionEvent({
        ...session,
        id: `cs_test_${randomBytes(8).toString("hex")}`,
        metadata: { ...session.metadata, pack: "video_2" },
      }),
    ).toMatchObject({ outcome: "ignored" });
  });

  it("builds the video Checkout line with its own name and kind, priced inline in minor units", () => {
    const form = topUpSessionForm({
      customerRef: "cus_1",
      tenantId: "ten_1",
      pack: "video_10h",
      credits: 5,
      amountMinor: 26_900,
      currency: "AED",
      purchasedBy: "usr_1",
      ...urls,
      idempotencyKey: "k",
      kind: "video_top_up",
    });
    expect(form).toMatchObject({
      mode: "payment",
      "line_items[0][price_data][unit_amount]": 26_900,
      "line_items[0][price_data][product_data][name]":
        "Academorix Video Analytics · 10 footage hours",
      "metadata[kind]": "video_top_up",
      "payment_intent_data[metadata][kind]": "video_top_up",
      "metadata[pack]": "video_10h",
    });
  });
});
