import { afterEach, describe, expect, it, vi } from "vitest";

import { disputeEvidenceFields, disputeEvidenceFileSlots, stripeProvider } from "./stripe";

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

  it("puts one file per Stripe field, overflowing once into uncategorized_file", () => {
    expect(
      disputeEvidenceFileSlots([
        { kind: "receipt", fileId: "fil_1" },
        { kind: "receipt", fileId: "fil_2" },
        { kind: "attendance_record", fileId: "fil_3" },
        { kind: "receipt", fileId: "fil_4" },
        { kind: "other", fileId: null },
      ]),
    ).toEqual({ receipt: "fil_1", uncategorized_file: "fil_2", service_documentation: "fil_3" });
  });

  it("uploads an evidence file to Stripe Files on the connected account", async () => {
    const calls: { url: string; headers: Record<string, string>; body: FormData }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body as FormData,
      });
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
    expect(calls[0]!.url).toBe("https://files.stripe.com/v1/files");
    expect(calls[0]!.headers["stripe-account"]).toBe("acct_academy");
    expect(calls[0]!.headers["idempotency-key"]).toBe("k10");
    expect(calls[0]!.body.get("purpose")).toBe("dispute_evidence");
    expect((calls[0]!.body.get("file") as File).name).toBe("receipt.pdf");
  });
});
