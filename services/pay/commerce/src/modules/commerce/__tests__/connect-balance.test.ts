import { withTenant } from "@academorix/db";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "#lib/testing";
import { guardDecision } from "#lib/support-access";
import { fakeStripe } from "../../../__tests__/fake-stripe";
import {
  monthBoundsIn,
  monthBoundsUtc,
  nextPayoutOf,
  statementsFrom,
  totalsFrom,
  withPayout,
  statusWire,
  type StatementRow,
} from "../actions/api-connect.action";
import { post } from "../services/ledger.service";
import { getOrm } from "../../../database/orm";
import {
  fakeStripeState,
  payoutBankReference,
  payoutDetailsOf,
  payoutFailureCode,
  type ConnectPayout,
} from "../services/stripe.service";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * R1-17 server changes M1 (balance: Stripe available / on the way, held, next payout, the month's
 * statement) and M2 (payout bank last 4 + name, schedule, payout failure code). Stripe is the fake
 * provider; nothing here calls Stripe. Fake data only.
 */

const po = (
  id: string,
  amountMinor: number,
  status: string,
  arrivalDate: string,
): ConnectPayout => ({
  id,
  amountMinor,
  currency: "AED",
  status,
  arrivalDate,
  createdAt: "2026-11-01T00:00:00.000Z",
  failureCode: null,
});

describe("month bounds and the period statement", () => {
  it("takes the UTC month", () => {
    const b = monthBoundsUtc(new Date("2026-12-31T23:30:00Z"));
    expect(b.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(b.end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("carries the balance over and sums the month in integer minor units", () => {
    const bounds = monthBoundsUtc(new Date("2026-11-17T10:00:00Z"));
    const row = (
      kind: string,
      account: string,
      bucket: "before" | "in",
      s: number,
    ): StatementRow => ({ currency: "AED", kind, account, bucket, s: String(s) });
    const st = statementsFrom(
      [
        row("card_payment", "cash", "before", 5_000),
        row("card_payment", "cash", "in", 10_000),
        row("platform_fee", "platform_fees", "in", 150),
        row("platform_fee", "cash", "in", -150),
        row("processing_fee", "processing_fees", "in", 320),
        row("processing_fee", "cash", "in", -320),
        row("refund_to_card", "cash", "in", -1_000),
        row("payout", "cash", "in", -4_000),
        row("dispute_funds", "cash", "in", -700),
      ],
      new Map([
        ["AED", 2_500],
        ["SAR", 900],
      ]),
      bounds,
    );
    expect(st.get("AED")).toEqual({
      periodStart: "2026-11-01",
      periodEnd: "2026-12-01",
      openingMinor: 5_000,
      collectedMinor: 10_000,
      feesMinor: 150,
      stripeFeesMinor: 320,
      refundedMinor: 1_000,
      heldMinor: 2_500,
      paidOutMinor: 4_000,
      otherMinor: -700,
      closingMinor: 5_000 + 10_000 - 150 - 320 - 1_000 - 4_000 - 700,
    });
    // A currency with only open disputes still gets a statement.
    expect(st.get("SAR")).toMatchObject({ heldMinor: 900, openingMinor: 0, closingMinor: 0 });
  });
});

describe("the balance and the statement come from the same rows (CN-14)", () => {
  const row = (
    currency: string,
    kind: string,
    account: string,
    bucket: "before" | "in",
    s: number,
  ): StatementRow => ({ currency, kind, account, bucket, s: String(s) });

  it("totals add both buckets: before the month and in it", () => {
    const t = totalsFrom([
      row("AED", "card_payment", "cash", "before", 5_000),
      row("AED", "card_payment", "cash", "in", 10_000),
      row("AED", "platform_fee", "platform_fees", "in", 150),
      row("AED", "platform_fee", "cash", "in", -150),
      row("AED", "processing_fee", "processing_fees", "in", 320),
      row("AED", "processing_fee", "cash", "in", -320),
      row("AED", "refund_to_card", "cash", "in", -1_000),
      row("AED", "payout", "cash", "in", -4_000),
      row("AED", "dispute_funds", "cash", "in", -700),
    ]).get("AED");
    expect(t).toEqual({
      balanceMinor: 5_000 + 10_000 - 150 - 320 - 1_000 - 4_000 - 700,
      collectedMinor: 15_000,
      feesMinor: 150,
      stripeFeesMinor: 320,
      refundedMinor: 1_000,
      paidOutMinor: 4_000,
    });
  });

  it("the balance equals the statement's closing for any set of rows (they cannot disagree)", () => {
    const bounds = monthBoundsUtc(new Date("2026-11-17T10:00:00Z"));
    // A deterministic spread of ledgers: each posting books its cash line and its fee-account line
    // as the ledger does, some before the month and some in it, in two currencies.
    const kinds = [
      ["card_payment", null],
      ["platform_fee", "platform_fees"],
      ["processing_fee", "processing_fees"],
      ["refund_to_card", null],
      ["payout", null],
      ["payout_reversed", null],
      ["dispute_funds", null],
    ] as const;
    for (let seed = 1; seed <= 60; seed++) {
      const rows: StatementRow[] = [];
      let x = seed * 7919;
      const next = (m: number) => (x = (x * 48271) % 2147483647) % m;
      for (let i = 0; i < 12; i++) {
        const [kind, feeAccount] = kinds[next(kinds.length)]!;
        const cur = next(2) === 0 ? "AED" : "SAR";
        const bucket = next(3) === 0 ? "before" : "in";
        const amount = 100 + next(9_000);
        const cash = kind === "card_payment" || kind === "payout_reversed" ? amount : -amount;
        rows.push(row(cur, kind, "cash", bucket, cash));
        // The fee kinds also book their own account, positive, equal to what left cash.
        if (feeAccount) rows.push(row(cur, kind, feeAccount, bucket, amount));
      }
      const statements = statementsFrom(rows, new Map(), bounds);
      for (const [cur, t] of totalsFrom(rows)) {
        expect(statements.get(cur)?.closingMinor, `seed ${seed} ${cur}`).toBe(t.balanceMinor);
      }
    }
  });
});

describe("next payout", () => {
  it("is the earliest payout in the currency that is not paid yet", () => {
    const list = [
      po("po_a", 1_000, "paid", "2026-11-01"),
      po("po_b", 2_000, "in_transit", "2026-11-20"),
      po("po_c", 3_000, "pending", "2026-11-18"),
      po("po_d", 4_000, "failed", "2026-11-10"),
    ];
    expect(nextPayoutOf(list, "AED")).toEqual({
      amountMinor: 3_000,
      arrivalDate: "2026-11-18",
      status: "pending",
    });
    expect(nextPayoutOf(list, "SAR")).toBeNull();
    expect(nextPayoutOf([po("po_e", 1, "paid", "2026-11-01")], "AED")).toBeNull();
  });
});

describe("Stripe's payout words", () => {
  it("maps failure codes to a fixed union; unknown becomes other; none is null", () => {
    expect(payoutFailureCode("insufficient_funds")).toBe("insufficient_funds");
    expect(payoutFailureCode("invalid_account_number")).toBe("invalid_account_number");
    expect(payoutFailureCode("some_new_stripe_code")).toBe("other");
    expect(payoutFailureCode(null)).toBeNull();
    expect(payoutFailureCode(undefined)).toBeNull();
  });

  it("keeps only the last 4, the bank name and the schedule of an account", () => {
    const d = payoutDetailsOf({
      external_accounts: {
        data: [
          { object: "card", last4: "9999" },
          { object: "bank_account", last4: "1111", bank_name: "Other Bank" },
          {
            object: "bank_account",
            last4: "3456",
            bank_name: "Emirates NBD",
            default_for_currency: true,
          },
        ],
      },
      settings: {
        payouts: { schedule: { interval: "weekly", delay_days: 7, weekly_anchor: "friday" } },
      },
    });
    expect(d).toEqual({
      bank: { last4: "3456", bankName: "Emirates NBD" },
      // No currency on the listed banks: none is listed per currency (CN-17).
      banks: [],
      schedule: { interval: "weekly", delayDays: 7, weeklyAnchor: "friday", monthlyAnchor: null },
    });
    expect(payoutDetailsOf({})).toEqual({ bank: null, banks: [], schedule: null });
    expect(
      payoutDetailsOf({
        settings: { payouts: { schedule: { interval: "manual", delay_days: 2 } } },
      }).schedule,
    ).toEqual({ interval: "manual", delayDays: null, weeklyAnchor: null, monthlyAnchor: null });
  });

  it("adds the bank and schedule to a status only when given", () => {
    const base = statusWire(null);
    expect(base.payoutBank).toBeNull();
    expect(
      withPayout(base, { bank: { last4: "3456", bankName: "Bank" }, schedule: null }).payoutBank,
    ).toEqual({ last4: "3456", bankName: "Bank" });
    expect(withPayout(base, null).payoutSchedule).toBeNull();
  });
});

describe("support sessions and logging (static)", () => {
  const src = readFileSync(join(__dirname, "../actions/api-connect.action.ts"), "utf8");
  const stripeSrc = readFileSync(join(__dirname, "../services/stripe.service.ts"), "utf8");

  it("GET /commerce/admin/connect is not tagged financial: a support session reads the status (CN-15)", () => {
    const at = src.indexOf('path: "/commerce/admin/connect",');
    const around = src.slice(src.lastIndexOf("api(", at), at + 400);
    expect(around).not.toMatch(/tags: \["financial"\]/);
    // ...and an operator acting for the member never gets the payout bank or schedule.
    // CN-17: the status says the bank was withheld, not that there is none.
    expect(src).toMatch(/a\.actingFor\s*\?\s*withPayout\(full, null, "withheld"\)/);
  });

  for (const path of ["/commerce/admin/connect/payouts", "/commerce/admin/connect/balance"])
    it(`GET ${path} is tagged financial, so an operator in a support session is refused`, () => {
      const at = src.indexOf(`path: "${path}",`);
      expect(at).toBeGreaterThan(0);
      const around = src.slice(src.lastIndexOf("api(", at), at + 200);
      expect(around).toContain('method: "GET"');
      expect(around).toMatch(/tags: \["financial"\]/);
      // The middleware's own decision for those tags: an operator acting for a member is refused.
      expect(
        guardDecision({
          operator: false,
          actingFor: {
            operatorUserID: "usr_op",
            operatorName: "Support",
            grantID: "sag_x",
            grantScope: "academy",
            sessionID: "ims_x",
            special: true,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
          tags: ["financial"],
        }),
      ).toEqual({ kind: "financial" });
    });

  for (const path of [
    "/commerce/admin/connect/onboarding",
    "/commerce/admin/connect/oauth-link",
    "/commerce/admin/connect/oauth-complete",
  ])
    it(`${path} (a Connect write) is tagged financial: a support session is refused`, () => {
      const at = src.indexOf(`path: "${path}",`);
      expect(at).toBeGreaterThan(0);
      const around = src.slice(src.lastIndexOf("api(", at), at + 200);
      expect(around).not.toContain('method: "GET"');
      expect(around).toMatch(/tags: \["financial"\]/);
    });

  it("no log call carries a bank detail", () => {
    for (const code of [src, stripeSrc]) {
      const calls = [...code.matchAll(/\b(?:warn|info|error|debug)\(\s*"[^"]*"[\s\S]*?\);/g)].map(
        (m) => m[0],
      );
      for (const c of calls)
        expect(c).not.toMatch(/last4|bankName|bank_name|external_account|payoutBank|iban/i);
    }
  });
});

describe("GET /commerce/admin/connect/balance and the payout reads (fake Stripe)", () => {
  let A: World;
  let B: World;
  let ref = "";
  let stripe: ReturnType<typeof fakeStripe> | null = null;
  afterEach(() => {
    stripe?.restore();
    stripe = null;
  });

  beforeAll(async () => {
    A = await makeWorld("m1a");
    B = await makeWorld("m1b");
    await commerce.startConnectOnboarding(
      {
        idempotencyKey: idem(),
        returnUrl: "https://app.academorix.test/finance/payouts?connect=done",
        refreshUrl: "https://app.academorix.test/finance/payouts?connect=retry",
      },
      { authData: A.owner },
    );
    const rows = await withTenant(await getOrm(), A.owner, (em) =>
      em.execute<{ account_ref: string }[]>(`SELECT account_ref FROM connect_accounts`),
    );
    ref = rows[0]!.account_ref;
    const lastMonth = new Date(monthBoundsUtc(new Date()).start.getTime() - 5 * 86_400_000);
    await withTenant(await getOrm(), A.owner, async (em) => {
      const move = (
        kind: "card_payment" | "platform_fee" | "processing_fee" | "refund_to_card" | "payout",
        key: string,
        entries: { account: string; amountMinor: number }[],
        at?: Date,
      ) =>
        post(em, {
          kind,
          memo: `m1 test ${key}`,
          key: `m1:${key}`,
          at,
          entries: entries.map((e) => ({ ...e, currency: "AED" })) as never,
        });
      await move(
        "card_payment",
        "opening",
        [
          { account: "cash", amountMinor: 5_000 },
          { account: "revenue", amountMinor: -5_000 },
        ],
        lastMonth,
      );
      await move("card_payment", "in", [
        { account: "cash", amountMinor: 10_000 },
        { account: "revenue", amountMinor: -10_000 },
      ]);
      await move("platform_fee", "fee", [
        { account: "platform_fees", amountMinor: 150 },
        { account: "cash", amountMinor: -150 },
      ]);
      await move("processing_fee", "sfee", [
        { account: "processing_fees", amountMinor: 320 },
        { account: "cash", amountMinor: -320 },
      ]);
      await move("refund_to_card", "refund", [
        { account: "revenue", amountMinor: 1_000 },
        { account: "cash", amountMinor: -1_000 },
      ]);
      await move("payout", "payout", [
        { account: "bank", amountMinor: 4_000 },
        { account: "cash", amountMinor: -4_000 },
      ]);
    });
  });

  it("answers Stripe's available and on-the-way, the next payout and the month's statement", async () => {
    fakeStripeState.balances.set(ref, [
      { currency: "AED", availableMinor: 7_000, pendingMinor: 2_500 },
    ]);
    fakeStripeState.payouts.set(ref, [
      po("po_m1_paid", 4_000, "paid", "2026-10-01"),
      po("po_m1_next", 2_500, "in_transit", "2026-11-19"),
    ]);
    const r = await commerce.connectBalance({ authData: A.finance });
    expect(r.stripe).toBe("ok");
    const aed = r.balances.find((b) => b.currency === "AED")!;
    expect(aed).toMatchObject({
      balanceMinor: 9_530,
      collectedMinor: 15_000,
      availableMinor: 7_000,
      onTheWayMinor: 2_500,
      heldMinor: 0,
      nextPayout: { amountMinor: 2_500, arrivalDate: "2026-11-19", status: "in_transit" },
    });
    expect(aed.statement).toMatchObject({
      openingMinor: 5_000,
      collectedMinor: 10_000,
      feesMinor: 150,
      stripeFeesMinor: 320,
      refundedMinor: 1_000,
      paidOutMinor: 4_000,
      closingMinor: 9_530,
    });
    for (const n of [aed.availableMinor, aed.onTheWayMinor, aed.statement.openingMinor])
      expect(Number.isInteger(n)).toBe(true);
  });

  it("a Stripe read failure keeps the ledger figures, nulls Stripe's, and never errors", async () => {
    stripe = fakeStripe();
    stripe.failNext("api_error", { method: "retrieveBalance" });
    const r = await commerce.connectBalance({ authData: A.finance });
    expect(r.stripe).toBe("unavailable");
    const aed = r.balances.find((b) => b.currency === "AED")!;
    expect(aed).toMatchObject({
      balanceMinor: 9_530,
      availableMinor: null,
      onTheWayMinor: null,
      nextPayout: null,
    });
    expect(aed.statement.closingMinor).toBe(9_530);
  });

  it("an academy that is not connected sees the ledger only; another academy sees none of it", async () => {
    const r = await commerce.connectBalance({ authData: B.finance });
    expect(r).toMatchObject({ stripe: "not_connected", balances: [] });
  });

  it("needs finance.manage", async () => {
    await expect(commerce.connectBalance({ authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(commerce.connectPayouts({ authData: A.frontDesk })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("status and payouts carry the masked bank, the schedule and a payout's failure code", async () => {
    fakeStripeState.payoutDetails.set(ref, {
      bank: { last4: "3456", bankName: "Emirates NBD" },
      schedule: { interval: "daily", delayDays: 3, weeklyAnchor: null, monthlyAnchor: null },
    });
    fakeStripeState.payouts.set(ref, [
      {
        ...po("po_m1_failed", 1_200, "failed", "2026-11-12"),
        failureCode: "invalid_account_number",
        bankReference: "FED12345",
      },
    ]);
    const s = await commerce.connectStatus({ authData: A.finance });
    expect(s.payoutBank).toEqual({ last4: "3456", bankName: "Emirates NBD" });
    expect(s.payoutSchedule).toMatchObject({ interval: "daily", delayDays: 3 });
    const p = await commerce.connectPayouts({ authData: A.finance });
    expect(p.payouts[0]).toMatchObject({
      status: "failed",
      failureCode: "invalid_account_number",
      bankReference: "FED12345",
    });
    expect(p.status.payoutBank).toEqual({ last4: "3456", bankName: "Emirates NBD" });
    // The other academy never sees it.
    expect((await commerce.connectStatus({ authData: B.finance })).payoutBank).toBeNull();
  });

  it("payouts still answer when the bank read fails", async () => {
    stripe = fakeStripe();
    stripe.failNext("api_error", { method: "retrieveAccount" });
    const p = await commerce.connectPayouts({ authData: A.finance });
    expect(p.payouts).toHaveLength(1);
    expect(p.status.payoutBank).toBeNull();
  });
});

describe("payoutBankReference (M5, R1-35)", () => {
  it("keeps the bank's reference only where the bank returned one", () => {
    expect(payoutBankReference({ status: "supported", value: " FED12345 " })).toBe("FED12345");
    expect(payoutBankReference({ status: "pending", value: null })).toBeNull();
    expect(payoutBankReference({ status: "unsupported", value: "x" })).toBeNull();
    expect(payoutBankReference({ status: "supported", value: "" })).toBeNull();
    expect(payoutBankReference({ status: "supported", value: "a b" })).toBeNull();
    expect(payoutBankReference({ status: "supported", value: "x".repeat(65) })).toBeNull();
    expect(payoutBankReference(null)).toBeNull();
  });
});

describe("the statement month is the academy's own (CN-13)", () => {
  it("cuts the month at local midnight, not at UTC midnight", () => {
    // Dubai is UTC+4: 01:00 on 1 December local is 21:00 UTC on 30 November.
    const payment = new Date("2026-11-30T21:00:00Z");
    const dec = monthBoundsIn(new Date("2026-12-01T00:30:00Z"), "Asia/Dubai");
    expect(dec.startDay).toBe("2026-12-01");
    expect(dec.endDay).toBe("2027-01-01");
    expect(dec.start.toISOString()).toBe("2026-11-30T20:00:00.000Z");
    expect(dec.end.toISOString()).toBe("2026-12-31T20:00:00.000Z");
    // The payment at 01:00 local on the 1st is inside December...
    expect(payment >= dec.start && payment < dec.end).toBe(true);
    // ...and outside the UTC November it used to be counted in.
    const utcNov = monthBoundsUtc(payment);
    expect(utcNov.start.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    // 23:30 UTC on 30 November is already December 1st, 03:30 in Dubai.
    expect(monthBoundsIn(new Date("2026-11-30T23:30:00Z"), "Asia/Dubai").startDay).toBe(
      "2026-12-01",
    );
  });

  it("handles a zone behind UTC and a daylight-saving change", () => {
    // New York in winter is UTC-5: local midnight on 1 December is 05:00 UTC.
    const dec = monthBoundsIn(new Date("2026-12-01T03:00:00Z"), "America/New_York");
    expect(dec.startDay).toBe("2026-11-01");
    expect(dec.start.toISOString()).toBe("2026-11-01T04:00:00.000Z");
    // Local midnight on 1 November is still daylight time (UTC-4); 1 December is standard (UTC-5).
    expect(dec.end.toISOString()).toBe("2026-12-01T05:00:00.000Z");
  });

  it("rolls the year over", () => {
    const b = monthBoundsIn(new Date("2026-12-15T12:00:00Z"), "Asia/Dubai");
    expect(b.endDay).toBe("2027-01-01");
  });
});
