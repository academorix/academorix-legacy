import { afterEach, describe, expect, it, vi } from "vitest";

import { stripeProvider } from "./stripe";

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
    ).toEqual({ feeMinor: 575, currency: "AED" });
    expect(calls[0]!.headers["stripe-account"]).toBe("acct_academy");
    expect(calls[0]!.url).toContain("expand[]=latest_charge.balance_transaction");
  });
});

describe("Stripe REST provider: disputes (ADR 0011)", () => {
  it("uploads an evidence file to Stripe Files on the dispute's account as multipart", async () => {
    let seen: { url: string; headers: Record<string, string>; body: unknown } | null = null;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      seen = { url, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body };
      return new Response(JSON.stringify({ id: "file_1" }), { status: 200 });
    });
    const out = await stripeProvider(KEY).uploadDisputeFile({
      accountRef: "acct_academy",
      name: "receipt.pdf",
      mime: "application/pdf",
      bytes: new TextEncoder().encode("%PDF-1.4 test"),
      idempotencyKey: "k7",
    });
    expect(out).toEqual({ id: "file_1" });
    const c = seen as unknown as { url: string; headers: Record<string, string>; body: FormData };
    expect(c.url).toBe("https://files.stripe.com/v1/files");
    expect(c.headers["stripe-account"]).toBe("acct_academy");
    expect(c.headers["idempotency-key"]).toBe("k7");
    // multipart: fetch sets the boundary itself, so no content-type is forced here.
    expect(c.headers["content-type"]).toBeUndefined();
    expect(c.body.get("purpose")).toBe("dispute_evidence");
    const file = c.body.get("file") as File;
    expect(file.name).toBe("receipt.pdf");
    expect(file.type).toBe("application/pdf");
  });

  it("submits the evidence hash (text + file ids) with submit=true on the account", async () => {
    const calls = stub({ id: "dp_1", status: "under_review" });
    const out = await stripeProvider(KEY).submitDisputeEvidence({
      disputeRef: "dp_1",
      accountRef: "acct_academy",
      evidence: { receipt: "file_1", access_activity_log: "Attended 4/4" },
      idempotencyKey: "k8",
    });
    expect(out).toEqual({ status: "under_review" });
    const c = calls[0]!;
    expect(c.url).toBe("https://api.stripe.com/v1/disputes/dp_1");
    expect(c.headers["stripe-account"]).toBe("acct_academy");
    expect(c.body.get("evidence[receipt]")).toBe("file_1");
    expect(c.body.get("evidence[access_activity_log]")).toBe("Attended 4/4");
    expect(c.body.get("submit")).toBe("true");
  });

  it("accepting closes the dispute on the account", async () => {
    const calls = stub({ id: "dp_1", status: "lost" });
    await stripeProvider(KEY).closeDispute({
      disputeRef: "dp_1",
      accountRef: "acct_academy",
      idempotencyKey: "k9",
    });
    expect(calls[0]!.url).toBe("https://api.stripe.com/v1/disputes/dp_1/close");
    expect(calls[0]!.headers["stripe-account"]).toBe("acct_academy");
  });

  it("a platform-account dispute carries no Stripe-Account header", async () => {
    const calls = stub({ id: "dp_2", status: "under_review" });
    await stripeProvider(KEY).submitDisputeEvidence({
      disputeRef: "dp_2",
      accountRef: null,
      evidence: { uncategorized_text: "x" },
      idempotencyKey: "k10",
    });
    expect(calls[0]!.headers["stripe-account"]).toBeUndefined();
  });
});
