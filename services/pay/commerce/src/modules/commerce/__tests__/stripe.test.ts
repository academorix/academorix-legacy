import { afterEach, describe, expect, it, vi } from "vitest";

import {
  disputeEvidenceFields,
  disputeEvidenceFileSlots,
  stripeKeyFor,
  stripeProvider,
} from "../services/stripe.service";

/*
 * Request shapes of the REST provider for direct charges (ADR 0006), with `fetch` stubbed — no
 * network, no key: the value below is a placeholder, not a Stripe key.
 */

const KEY = "sk_test_placeholder";
type Call = { url: string; headers: Record<string, string>; body: URLSearchParams };

function stub(response: unknown): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: new URLSearchParams(String(init?.body ?? "")),
    });
    return new Response(JSON.stringify(response), { status: 200 });
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("Stripe REST provider: direct charges", () => {
  it("creates the PaymentIntent ON the connected account with the application fee, no transfer", async () => {
    const calls = stub({
      id: "pi_1",
      client_secret: "pi_1_secret",
      status: "requires_payment_method",
    });
    await stripeProvider(KEY).createPaymentIntent({
      amountMinor: 18_900,
      currency: "AED",
      paymentMethodRef: null,
      customerRef: "cus_1",
      onAccount: { accountRef: "acct_academy", applicationFeeMinor: 284 },
      metadata: { tenant_id: "ten_x" },
      idempotencyKey: "k1",
    });
    const [c] = calls;
    expect(c!.url).toBe("https://api.stripe.com/v1/payment_intents");
    expect(c!.headers["stripe-account"]).toBe("acct_academy");
    expect(c!.body.get("application_fee_amount")).toBe("284");
    expect(c!.body.get("amount")).toBe("18900");
    expect(c!.body.get("customer")).toBe("cus_1");
    expect([...c!.body.keys()].some((k) => k.startsWith("transfer_data"))).toBe(false);
  });

  it("a platform-account intent carries no Stripe-Account header and no fee", async () => {
    const calls = stub({ id: "pi_2", client_secret: null, status: "processing" });
    await stripeProvider(KEY).createPaymentIntent({
      amountMinor: 100,
      currency: "AED",
      paymentMethodRef: null,
      onAccount: null,
      metadata: {},
      idempotencyKey: "k2",
    });
    expect(calls[0]!.headers["stripe-account"]).toBeUndefined();
    expect(calls[0]!.body.has("application_fee_amount")).toBe(false);
  });

  it("refunds on the connected account and gives the application fee back", async () => {
    const calls = stub({ id: "re_1", status: "succeeded" });
    await stripeProvider(KEY).refund({
      paymentIntentRef: "pi_1",
      amountMinor: 9_450,
      accountRef: "acct_academy",
      metadata: {},
      idempotencyKey: "k3",
    });
    expect(calls[0]!.headers["stripe-account"]).toBe("acct_academy");
    expect(calls[0]!.body.get("refund_application_fee")).toBe("true");
    expect(calls[0]!.body.has("reverse_transfer")).toBe(false);
  });

  it("reads a refund's settlement rate from its balance transaction (row 2.48)", async () => {
    const calls = stub({
      id: "re_2",
      status: "succeeded",
      balance_transaction: { currency: "aed", exchange_rate: 0.9793 },
    });
    const re = await stripeProvider(KEY).refund({
      paymentIntentRef: "pi_1",
      amountMinor: 5_000,
      accountRef: "acct_academy",
      metadata: {},
      idempotencyKey: "k3b",
    });
    expect(calls[0]!.body.get("expand[]")).toBe("balance_transaction");
    expect(re.settlement).toEqual({ currency: "AED", exchangeRate: 0.9793 });
    // Not expanded (an id) or pending: no settlement, so the refund falls back to the ECB.
    stub({ id: "re_3", status: "pending", balance_transaction: "txn_1" });
    const pending = await stripeProvider(KEY).refund({
      paymentIntentRef: "pi_1",
      amountMinor: 5_000,
      accountRef: null,
      metadata: {},
      idempotencyKey: "k3c",
    });
    expect(pending.settlement).toBeNull();
  });

  it("reads a dashboard refund's settlement on the account it was made on (row 2.48)", async () => {
    const calls = stub({
      id: "re_4",
      balance_transaction: { currency: "usd", exchange_rate: 0.2723 },
    });
    const p = stripeProvider(KEY);
    expect(await p.refundSettlement({ refundRef: "re_4", accountRef: "acct_academy" })).toEqual({
      currency: "USD",
      exchangeRate: 0.2723,
    });
    expect(calls[0]!.url).toContain("refunds/re_4?expand[]=balance_transaction");
    expect(calls[0]!.headers["stripe-account"]).toBe("acct_academy");
    stub({ id: "re_5", balance_transaction: null });
    expect(await p.refundSettlement({ refundRef: "re_5", accountRef: null })).toBeNull();
  });

  it("Customers and SetupIntents live on the connected account", async () => {
    const calls = stub({ id: "x_1", client_secret: "s", status: "requires_payment_method" });
    const p = stripeProvider(KEY);
    await p.createCustomer({ accountRef: "acct_academy", metadata: {}, idempotencyKey: "k4" });
    await p.createSetupIntent({
      accountRef: "acct_academy",
      customerRef: "cus_1",
      metadata: {},
      idempotencyKey: "k5",
    });
    expect(calls.map((c) => c.headers["stripe-account"])).toEqual(["acct_academy", "acct_academy"]);
  });

  it("account erasure: detaches the card and deletes the Customer on the connected account; gone is done", async () => {
    // Each answer in turn: [status, body]; every call is recorded with its method.
    const answers: [number, unknown][] = [];
    const calls: { url: string; method: string; account: string | undefined }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, method: init?.method ?? "GET", account: headers["stripe-account"] });
      const [status, body] = answers.shift() ?? [500, {}];
      return new Response(JSON.stringify(body), { status });
    });
    const p = stripeProvider(KEY);
    const card = { paymentMethodRef: "pm_1", accountRef: "acct_academy", idempotencyKey: "k9" };
    answers.push([200, { id: "pm_1", customer: "cus_1" }], [200, { id: "pm_1", customer: null }]);
    expect(await p.detachPaymentMethod(card)).toEqual({ outcome: "detached" });
    expect(calls.map((c) => [c.method, c.url.split("/v1/")[1], c.account])).toEqual([
      ["GET", "payment_methods/pm_1", "acct_academy"],
      ["POST", "payment_methods/pm_1/detach", "acct_academy"],
    ]);
    // Attached to nobody, or no such card: done, no detach call.
    answers.push([200, { id: "pm_1", customer: null }]);
    expect(await p.detachPaymentMethod(card)).toEqual({ outcome: "gone" });
    answers.push([404, { error: { code: "resource_missing" } }]);
    expect(await p.detachPaymentMethod(card)).toEqual({ outcome: "gone" });
    expect(calls).toHaveLength(4);
    answers.push([200, { id: "cus_1", deleted: true }]);
    const customer = { customerRef: "cus_1", accountRef: "acct_academy" };
    expect(await p.deleteCustomer(customer)).toEqual({ outcome: "deleted" });
    expect(calls[4]).toMatchObject({ method: "DELETE", account: "acct_academy" });
    expect(calls[4]!.url).toContain("customers/cus_1");
    answers.push([404, { error: { code: "resource_missing" } }]);
    expect(await p.deleteCustomer(customer)).toEqual({ outcome: "gone" });
    // Any other trouble throws (the erasure step rolls back and is retried).
    answers.push([500, { error: { code: "api_error" } }]);
    await expect(p.deleteCustomer(customer)).rejects.toThrow(/payment provider unavailable: 500/);
    answers.push([403, { error: { code: "account_invalid" } }]);
    await expect(p.detachPaymentMethod(card)).rejects.toThrow(/payment provider unavailable/);
  });

  it("creates the connected account with the owner's controller settings, not a legacy type", async () => {
    const calls = stub({ id: "acct_new" });
    await stripeProvider(KEY).createConnectAccount({
      country: "AE",
      metadata: { tenant_id: "ten_x" },
      idempotencyKey: "k6",
    });
    const b = calls[0]!.body;
    expect(b.has("type")).toBe(false);
    expect(b.get("controller[fees][payer]")).toBe("account");
    expect(b.get("controller[losses][payments]")).toBe("stripe");
    expect(b.get("controller[requirement_collection]")).toBe("stripe");
    expect(b.get("controller[stripe_dashboard][type]")).toBe("full");
    expect(calls[0]!.headers["stripe-account"]).toBeUndefined();
  });

  it("reads Stripe's processing fee from the charge's balance transaction (not our fee)", async () => {
    const calls = stub({
      latest_charge: {
        balance_transaction: {
          currency: "aed",
          exchange_rate: 0.9793,
          fee_details: [
            { amount: 284, type: "application_fee" },
            { amount: 548, type: "stripe_fee" },
            { amount: 27, type: "tax" },
          ],
        },
      },
    });
    expect(
      await stripeProvider(KEY).processingFee({
        accountRef: "acct_academy",
        paymentIntentRef: "pi_1",
        amountMinor: 18_900,
        currency: "AED",
      }),
    ).toEqual({ feeMinor: 575, currency: "AED", exchangeRate: 0.9793 });
    expect(calls[0]!.headers["stripe-account"]).toBe("acct_academy");
    expect(calls[0]!.url).toContain("expand[]=latest_charge.balance_transaction");
  });
});

describe("dispute evidence (row 2.2)", () => {
  it("maps kinds to Stripe text fields and joins entries sharing a field", () => {
    expect(
      disputeEvidenceFields([
        { kind: "attendance_record", name: "Register", text: "Attended 4 of 4" },
        { kind: "receipt", name: "INV-1" },
        { kind: "customer_communication", name: "Email", text: "Thanks!" },
      ]),
    ).toEqual({
      access_activity_log: "Register\nAttended 4 of 4",
      uncategorized_text: "INV-1\n\nEmail\nThanks!",
    });
  });

  it("caps each field at Stripe's limit", () => {
    const out = disputeEvidenceFields([{ kind: "other", name: "x", text: "a".repeat(30_000) }]);
    expect(out.uncategorized_text).toHaveLength(20_000);
  });

  it("submits on the connected account the charge was made on", async () => {
    const calls = stub({ id: "dp_1", status: "under_review" });
    const out = await stripeProvider(KEY).submitDisputeEvidence({
      disputeRef: "dp_1",
      accountRef: "acct_academy",
      evidence: { uncategorized_text: "INV-1" },
      idempotencyKey: "k9",
    });
    expect(out.status).toBe("under_review");
    expect(calls[0]!.url).toBe("https://api.stripe.com/v1/disputes/dp_1");
    expect(calls[0]!.headers["stripe-account"]).toBe("acct_academy");
    expect(calls[0]!.body.get("evidence[uncategorized_text]")).toBe("INV-1");
    expect(calls[0]!.body.get("submit")).toBe("true");
  });

  it("puts one file per Stripe field, spilling to uncategorized_file, then overflow", () => {
    expect(
      disputeEvidenceFileSlots([
        { kind: "receipt", fileId: "f1" },
        { kind: "attendance_record", fileId: "f2" },
        { kind: "receipt", fileId: "f3" },
        { kind: "other" },
        { kind: "receipt", fileId: "f4" },
      ]),
    ).toEqual({
      slots: { receipt: "f1", service_documentation: "f2", uncategorized_file: "f3" },
      overflow: ["f4"],
    });
  });

  it("uploads a file to Stripe Files on the connected account", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ id: "file_1" }), { status: 200 });
    });
    const out = await stripeProvider(KEY).uploadDisputeFile({
      accountRef: "acct_academy",
      name: "receipt.pdf",
      mime: "application/pdf",
      bytes: new Uint8Array([1, 2, 3]),
      idempotencyKey: "k10",
    });
    expect(out.id).toBe("file_1");
    expect(seen!.url).toBe("https://files.stripe.com/v1/files");
    const headers = seen!.init.headers as Record<string, string>;
    expect(headers["stripe-account"]).toBe("acct_academy");
    expect(headers["idempotency-key"]).toBe("k10");
    const body = seen!.init.body as FormData;
    expect(body.get("purpose")).toBe("dispute_evidence");
    expect((body.get("file") as File).size).toBe(3);
  });
});

describe("Stripe key choice: sandbox academies run in test mode (row 20.28)", () => {
  const liveKey = "sk_live_placeholder";
  const testKey = "sk_test_placeholder";

  it("a sandbox takes the test key, even in production, and never the live one", () => {
    expect(stripeKeyFor({ sandbox: true, liveKey, testKey, production: true })).toEqual({
      key: testKey,
    });
    expect(stripeKeyFor({ sandbox: true, liveKey, testKey: undefined, production: true })).toEqual({
      fake: true,
    });
  });

  it("a sandbox refuses a live key set as its test key", () => {
    expect(
      stripeKeyFor({ sandbox: true, liveKey: undefined, testKey: liveKey, production: true }),
    ).toHaveProperty("refusal");
  });

  it("a live academy never uses the test secret and keeps the live-key guard", () => {
    expect(stripeKeyFor({ sandbox: false, liveKey, testKey, production: true })).toEqual({
      key: liveKey,
    });
    expect(stripeKeyFor({ sandbox: false, liveKey, testKey, production: false })).toHaveProperty(
      "refusal",
    );
    expect(stripeKeyFor({ sandbox: false, liveKey: undefined, testKey, production: true })).toEqual(
      { fake: true },
    );
  });
});
