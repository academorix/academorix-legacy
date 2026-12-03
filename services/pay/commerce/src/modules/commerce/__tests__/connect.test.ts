import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { commerce, tenancy } from "~encore/clients";

import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { authAs, grant, idem, outcomeOf } from "#lib/testing";
import {
  connectOAuthRedirectUri,
  connectOAuthReturnLocation,
  kybGate,
  payFeeBps,
} from "../actions/api-connect.action";
import { getOrm } from "../../../database/orm";
import { signStripePayload } from "../services/stripe.service";
import {
  makeWorld,
  noSessionCallers,
  supportSession,
  type World,
} from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../actions/webhook.action";

/*
 * Stripe Connect onboarding skeleton (api-connect.ts): the connected account is created once per
 * academy, the hosted link is fresh each time, `account.updated` (signed) moves the flags, and a
 * second academy sees none of it. The local fake provider answers; no secret is needed.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret
const urls = {
  returnUrl: "https://app.academorix.test/settings/payments?connect=done",
  refreshUrl: "https://app.academorix.test/settings/payments?connect=retry",
};

let A: World;
let B: World;

beforeAll(async () => {
  A = await makeWorld("cna");
  B = await makeWorld("cnb");
});

async function accountRef(w: World): Promise<string> {
  const rows = await withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ account_ref: string }[]>(`SELECT account_ref FROM connect_accounts`),
  );
  return rows[0]!.account_ref;
}

describe("KYB before Academorix Pay (row 17.6)", () => {
  it("refuses only a new account while the flag is on and the business is unverified", () => {
    expect(kybGate({ required: true, hasAccount: false, verified: false })).toMatch(/business/);
    expect(kybGate({ required: true, hasAccount: false, verified: true })).toBeNull();
    expect(kybGate({ required: true, hasAccount: true, verified: false })).toBeNull();
    expect(kybGate({ required: false, hasAccount: false, verified: false })).toBeNull();
  });
});

describe("Stripe Connect onboarding", () => {
  it("starts not connected; onboarding creates one account and a fresh hosted link", async () => {
    expect(await commerce.connectStatus({ authData: A.finance })).toMatchObject({
      connected: false,
      state: "not_started",
    });
    const first = await commerce.startConnectOnboarding(
      { idempotencyKey: idem(), ...urls },
      { authData: A.owner },
    );
    expect(first.url).toMatch(/^https:\/\//);
    expect(first.status).toMatchObject({ connected: true, state: "onboarding", country: "AE" });
    expect(first.status.accountRef).toMatch(/^acct_…/);
    const again = await commerce.startConnectOnboarding(
      { idempotencyKey: idem(), ...urls },
      { authData: A.finance },
    );
    expect(again.status.accountRef).toBe(first.status.accountRef);
  });

  it("refuses a chat's write and an outside app onboarding and the OAuth link (ACA-3978)", async () => {
    for (const [who, authData] of Object.entries(noSessionCallers(A.owner))) {
      expect(
        await outcomeOf(
          commerce.startConnectOnboarding({ idempotencyKey: idem(), ...urls }, { authData }),
        ),
        who,
      ).toBe("step_up_required");
      expect(
        await outcomeOf(commerce.startConnectOAuth({ redirectUri: urls.returnUrl }, { authData })),
        who,
      ).toBe("step_up_required");
    }
  });

  it("refuses a support session onboarding and the OAuth link at the guard; nothing is written (ACA-3978 p2)", async () => {
    // commerce mounts impersonationGuard and both endpoints are tagged `financial`: a support
    // session is refused there, before the handler runs, with or without security.stepUpPolicy.
    // The handler's own refusal (requireStepUpFor, defence in depth) is proven in
    // service-kit step-up-policy.test.ts.
    const C = await makeWorld("cnss");
    const authData = supportSession(C.owner);
    expect(
      await outcomeOf(
        commerce.startConnectOnboarding({ idempotencyKey: idem(), ...urls }, { authData }),
      ),
    ).toBe("support_session_financial_refused");
    expect(
      await outcomeOf(commerce.startConnectOAuth({ redirectUri: urls.returnUrl }, { authData })),
    ).toBe("support_session_financial_refused");
    // Nothing was written: no connected account and no OAuth state for the academy.
    const rows = await withTenant(await getOrm(), C.owner, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT ((SELECT COUNT(*) FROM connect_accounts) +
                 (SELECT COUNT(*) FROM connect_oauth_states))::text AS n`,
      ),
    );
    expect(rows[0]!.n).toBe("0");
    expect(await commerce.connectStatus({ authData: C.finance })).toMatchObject({
      connected: false,
      state: "not_started",
    });
  });

  it("refuses a non-https return URL and non-finance roles", async () => {
    await expect(
      commerce.startConnectOnboarding(
        { idempotencyKey: idem(), ...urls, returnUrl: "http://evil.example/x" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(commerce.connectStatus({ authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("a sandbox academy connects its own test-mode account, apart from live (row 20.28)", async () => {
    const live = await makeWorld("cns");
    const sbx = await tenancy.createSandbox({ idempotencyKey: idem() }, { authData: live.owner });
    const sandboxOwner = authAs({ tenantID: sbx.tenantId, grants: [grant("owner", "sbx")] });
    // Linking an existing (live) Stripe account is refused in a sandbox.
    await expect(
      commerce.startConnectOAuth({ redirectUri: urls.returnUrl }, { authData: sandboxOwner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    // Isolation: the sandbox has no account until it connects its own.
    expect(await commerce.connectStatus({ authData: sandboxOwner })).toMatchObject({
      connected: false,
      state: "not_started",
    });
    const sb = await commerce.startConnectOnboarding(
      { idempotencyKey: idem(), ...urls },
      { authData: sandboxOwner },
    );
    expect(sb.status.connected).toBe(true);
    // Live is unaffected until it connects its own.
    expect(await commerce.connectStatus({ authData: live.owner })).toMatchObject({
      connected: false,
    });
    const ok = await commerce.startConnectOnboarding(
      { idempotencyKey: idem(), ...urls },
      { authData: live.owner },
    );
    expect(ok.status.connected).toBe(true);
  });

  it("a signed account.updated moves the flags; a replay is a no-op", async () => {
    const ref = await accountRef(A);
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type: "account.updated",
      account: ref,
      data: {
        object: {
          id: ref,
          object: "account",
          charges_enabled: true,
          payouts_enabled: true,
          details_submitted: true,
          requirements: { currently_due: [] },
          metadata: { tenant_id: A.tenantId },
        },
      },
    });
    const sig = signStripePayload(body, SECRET);
    expect(await handleStripeWebhook(body, sig, SECRET)).toMatchObject({ outcome: "applied" });
    expect(await handleStripeWebhook(body, sig, SECRET)).toMatchObject({ outcome: "duplicate" });
    expect(await commerce.connectStatus({ authData: A.finance })).toMatchObject({
      state: "active",
      chargesEnabled: true,
      payoutsEnabled: true,
      currentlyDue: [],
    });
    const p = await commerce.connectPayouts({ authData: A.finance });
    expect(p.payouts).toEqual([]);
    expect(p.status.state).toBe("active");
  });

  it("E.41 the payouts CSV: a header and the row count only in the audit, and reports.export is needed", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const out = await commerce.connectPayoutsCsv({ authData: A.finance });
      expect(out.filename).toMatch(/^payouts-\d{4}-\d{2}-\d{2}\.csv$/);
      // the local fake provider has no payouts: the file is the header line alone
      expect(out).toMatchObject({ rows: 0 });
      expect(out.csv.split("\r\n").filter(Boolean)).toEqual([
        "Payout,Status,Arrival date,Created at,Currency,Amount (minor units),Failure code,Bank reference",
      ]);
      const exported = audit.mock.calls
        .map((c) => c[0])
        .filter((m) => m.action === "report.exported");
      expect(exported).toHaveLength(1);
      expect(exported[0]!.target.id).toBe("connect-payouts");
      expect(exported[0]!.changes).toEqual([{ field: "rows", after: 0, class: "internal" }]);
    } finally {
      audit.mockRestore();
    }
    // a family member is refused (nothing is read from the provider, nothing is audited)
    await expect(commerce.connectPayoutsCsv({ authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("is tenant-isolated: B sees no account, and A's account can't be moved through B", async () => {
    expect(await commerce.connectStatus({ authData: B.finance })).toMatchObject({
      connected: false,
    });
    const ref = await accountRef(A);
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type: "account.updated",
      data: {
        object: {
          id: ref,
          object: "account",
          charges_enabled: false,
          payouts_enabled: false,
          details_submitted: false,
          metadata: { tenant_id: B.tenantId },
        },
      },
    });
    expect(await handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET)).toMatchObject({
      outcome: "ignored",
    });
    expect((await commerce.connectStatus({ authData: A.finance })).state).toBe("active");
    const bare = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM connect_accounts`),
    );
    expect(Number(bare[0]!.n)).toBe(0);
  });
});

describe("Academorix Pay: direct charges, fees, refunds, payouts, merchant wallet (D6)", () => {
  const signed = (o: Record<string, unknown>) => {
    const body = JSON.stringify({ id: `evt_${randomBytes(8).toString("hex")}`, ...o });
    return handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
  };
  const succeeded = (account: string | undefined, piRef: string, w: World, invoiceId: string) =>
    signed({
      type: "payment_intent.succeeded",
      ...(account ? { account } : {}),
      data: {
        object: {
          id: piRef,
          object: "payment_intent",
          amount: 18_900,
          currency: "aed",
          status: "succeeded",
          metadata: { tenant_id: w.tenantId, invoice_id: invoiceId },
        },
      },
    });
  async function kitOrderPaid(w: World) {
    const kit = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training top",
        description: "Top",
        priceMinor: 18_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: w.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: w.family.userID,
        scopeId: w.dubai.id,
        lines: [{ productId: kit.id, quantity: 1 }],
        submit: true,
      },
      { authData: w.owner },
    );
    return commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: w.family },
    );
  }
  let aInvoiceId = "";

  it("a card payment is created ON the academy's account with the 1.5% fee; Stripe's fee is the academy's", async () => {
    const ref = await accountRef(A); // active since the account.updated test above
    const paid = await kitOrderPaid(A);
    aInvoiceId = paid.invoice.id;
    expect(paid.byCard.amountMinor).toBe(18_900);
    expect(paid.paymentIntent?.stripeAccountId).toBe(ref);
    const [pi] = await withTenant(await getOrm(), A.owner, (em) =>
      em.execute<{ account_ref: string; application_fee_minor: string }[]>(
        `SELECT account_ref, application_fee_minor::text FROM payment_intents WHERE provider_ref = ?`,
        [paid.paymentIntent!.providerRef],
      ),
    );
    expect(pi).toEqual({ account_ref: ref, application_fee_minor: "284" }); // 1.5 % of 189.00

    // The same intent reported without its account (platform endpoint) settles nothing.
    expect(
      await succeeded(undefined, paid.paymentIntent!.providerRef, A, paid.invoice.id),
    ).toMatchObject({ outcome: "ignored" });
    expect(await succeeded(ref, paid.paymentIntent!.providerRef, A, paid.invoice.id)).toMatchObject(
      { outcome: "applied" },
    );
    let w = await commerce.connectBalance({ authData: A.finance });
    expect(w.feeBps).toBe(150);
    // Fake provider's Stripe fee: 2.9 % + 1.00 → 548 + 100. The R1-17 balance also carries Stripe figures, held, nextPayout and a statement (connect-balance.test.ts); this pins the ledger figures.
    expect(w.balances).toMatchObject([
      {
        currency: "AED",
        collectedMinor: 18_900,
        feesMinor: 284,
        stripeFeesMinor: 648,
        refundedMinor: 0,
        paidOutMinor: 0,
        lastReconciledAt: null,
        driftMinor: null,
        balanceMinor: 17_968,
      },
    ]);

    const payout = {
      id: `po_${randomBytes(6).toString("hex")}`,
      object: "payout",
      amount: 17_968,
      currency: "aed",
    };
    expect(
      await signed({ type: "payout.paid", account: ref, data: { object: payout } }),
    ).toMatchObject({ outcome: "applied" });
    w = await commerce.connectBalance({ authData: A.finance });
    expect(w.balances[0]).toMatchObject({ paidOutMinor: 17_968, balanceMinor: 0 });

    // The payout came back: the money is on the Stripe balance again.
    expect(
      await signed({ type: "payout.failed", account: ref, data: { object: payout } }),
    ).toMatchObject({ outcome: "applied" });
    w = await commerce.connectBalance({ authData: A.finance });
    expect(w.balances[0]).toMatchObject({ paidOutMinor: 0, balanceMinor: 17_968 });
  });

  it("refunds give Academorix's fee back proportionally, all of it once fully refunded", async () => {
    const half = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        invoiceId: aInvoiceId,
        amountMinor: 9_450,
        destination: "card",
        reason: "goodwill",
        note: "Half back",
      },
      { authData: A.finance },
    );
    expect(half.status).toBe("processed");
    let w = await commerce.connectBalance({ authData: A.finance });
    expect(w.balances[0]).toMatchObject({
      refundedMinor: 9_450,
      feesMinor: 142, // 284 − 142 given back
      stripeFeesMinor: 648, // Stripe keeps its processing fee
      balanceMinor: 17_968 - 9_450 + 142,
    });
    await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        invoiceId: aInvoiceId,
        amountMinor: 9_450,
        destination: "card",
        reason: "goodwill",
        note: "The rest",
      },
      { authData: A.finance },
    );
    w = await commerce.connectBalance({ authData: A.finance });
    expect(w.balances[0]).toMatchObject({ refundedMinor: 18_900, feesMinor: 0 });

    // Stripe could not return the second refund (signed, on A's account): its fee is re-booked.
    const [last] = await withTenant(await getOrm(), A.owner, (em) =>
      em.execute<{ provider_ref: string }[]>(
        `SELECT provider_ref FROM refunds WHERE note = 'The rest'`,
      ),
    );
    const failed = {
      type: "refund.failed",
      account: await accountRef(A),
      data: {
        object: {
          id: last!.provider_ref,
          object: "refund",
          amount: 9_450,
          currency: "aed",
          status: "failed",
          metadata: { tenant_id: A.tenantId },
        },
      },
    };
    expect(await signed(failed)).toMatchObject({ outcome: "applied" });
    expect(await signed(failed)).toMatchObject({ outcome: "ignored" }); // new event id, same refund
    w = await commerce.connectBalance({ authData: A.finance });
    expect(w.balances[0]).toMatchObject({ refundedMinor: 9_450, feesMinor: 142 });
  });

  it("a webhook from account A never settles academy B's invoice, whatever its metadata says", async () => {
    const ref = await accountRef(A);
    // B is not connected: its card payment is on the platform account (non-production only).
    const paid = await kitOrderPaid(B);
    expect(paid.paymentIntent?.stripeAccountId).toBeNull();
    expect(await succeeded(ref, paid.paymentIntent!.providerRef, B, paid.invoice.id)).toMatchObject(
      { outcome: "ignored" },
    );
    // An intent the academy made on its own account (not ours) settles nothing either.
    expect(await succeeded(ref, "pi_madeOnTheirDashboard", A, aInvoiceId)).toMatchObject({
      outcome: "ignored",
    });
    const inv = await commerce.familyInvoice({ id: paid.invoice.id }, { authData: B.family });
    expect(inv.status).not.toBe("paid");
    // B's own (platform) intent still settles from the platform endpoint.
    expect(
      await succeeded(undefined, paid.paymentIntent!.providerRef, B, paid.invoice.id),
    ).toMatchObject({ outcome: "applied" });
  });

  it("is tenant-isolated: B's wallet holds only its own payment and a payout on A's account never reaches B", async () => {
    // Only B's own (platform) payment from the test above: none of A's fees, refunds or payouts.
    expect((await commerce.connectBalance({ authData: B.finance })).balances).toMatchObject([
      {
        currency: "AED",
        collectedMinor: 18_900,
        feesMinor: 0,
        stripeFeesMinor: 0,
        refundedMinor: 0,
        paidOutMinor: 0,
        lastReconciledAt: null,
        driftMinor: null,
        balanceMinor: 18_900,
      },
    ]);
    await expect(commerce.connectBalance({ authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // A payout on an account nobody owns is not booked anywhere.
    expect(
      await signed({
        type: "payout.paid",
        account: "acct_unknown0000",
        data: { object: { id: "po_unknown", object: "payout", amount: 100, currency: "aed" } },
      }),
    ).toMatchObject({ outcome: "unknown_tenant" });
  });

  it("the application fee follows the academy's plan: trial = Pro, no plan = Starter", async () => {
    const C = await makeWorld("cnp");
    const set = (plan: string, status?: "trialing" | "active") =>
      tenancy.setAcademyPlan({ plan, status }, { authData: C.owner });
    expect(await payFeeBps(C.tenantId)).toBe(150); // no plan record
    for (const [plan, bps] of [
      ["starter", 150],
      ["pro", 100],
      ["business", 75],
      ["enterprise", 50], // D23: 0.5 % (a contract may agree down to 0.4 %)
    ] as const) {
      await set(plan);
      expect(await payFeeBps(C.tenantId)).toBe(bps);
      expect((await commerce.connectBalance({ authData: C.finance })).feeBps).toBe(bps);
    }
    await set("starter", "trialing"); // a trial runs on Pro
    expect(await payFeeBps(C.tenantId)).toBe(100);
  });
});

describe("Stripe Connect: I already have a Stripe account (OAuth)", () => {
  let O: World;
  let P: World;
  beforeAll(async () => {
    O = await makeWorld("cno");
    P = await makeWorld("cnp");
  });

  const stateOf = (url: string): string => {
    const state = new URL(url).searchParams.get("state");
    expect(state).toBeTruthy();
    return state!;
  };

  it("links the existing account through a state bound to the academy, once", async () => {
    const link = await commerce.startConnectOAuth(
      { redirectUri: "https://app.academorix.test/settings/pay" },
      { authData: O.owner },
    );
    const u = new URL(link.url);
    expect(u.origin + u.pathname).toBe("https://connect.stripe.com/oauth/authorize");
    expect(u.searchParams.get("scope")).toBe("read_write");
    const state = stateOf(link.url);
    // Stripe sees only the one registered URL; the academy's own page is kept server side.
    expect(u.searchParams.get("redirect_uri")).toBe(connectOAuthRedirectUri());
    expect(link.url).not.toContain("settings%2Fpay");
    expect(
      await connectOAuthReturnLocation(new URLSearchParams({ code: "ac_code", state, evil: "1" })),
    ).toBe(`https://app.academorix.test/settings/pay?code=ac_code&state=${state}`);
    expect(
      await connectOAuthReturnLocation(new URLSearchParams({ code: "x", state: "f".repeat(48) })),
    ).toBeNull();
    expect(await connectOAuthReturnLocation(new URLSearchParams({ state: "../x" }))).toBeNull();

    // Another academy can't complete this academy's round trip.
    await expect(
      commerce.completeConnectOAuth(
        { idempotencyKey: idem(), code: "ac_code", state },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    const linked = await commerce.completeConnectOAuth(
      { idempotencyKey: idem(), code: "ac_code", state },
      { authData: O.owner },
    );
    expect(linked).toMatchObject({ connected: true, state: "onboarding" });
    expect(linked.accountRef).toMatch(/^acct_…/);
    expect(await commerce.connectStatus({ authData: P.finance })).toMatchObject({
      connected: false,
    });

    // The state is single-use, and the return hop forgets it too.
    expect(await connectOAuthReturnLocation(new URLSearchParams({ code: "c", state }))).toBeNull();
    await expect(
      commerce.completeConnectOAuth(
        { idempotencyKey: idem(), code: "ac_code", state },
        { authData: O.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // An academy with an account can't start a second link.
    await expect(
      commerce.startConnectOAuth(
        { redirectUri: "https://app.academorix.test/settings/pay" },
        { authData: O.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("one Stripe account cannot be linked to two academies (audit 1, L3)", async () => {
    const Q = await makeWorld("cnq");
    const link = (w: World) =>
      commerce
        .startConnectOAuth(
          { redirectUri: "https://app.academorix.test/settings/pay" },
          { authData: w.owner },
        )
        .then((l) => stateOf(l.url));
    // The fake provider answers the same account for the same code: the owner's one account.
    const code = `ac_shared_${randomBytes(4).toString("hex")}`;
    await commerce.completeConnectOAuth(
      { idempotencyKey: idem(), code, state: await link(Q) },
      { authData: Q.owner },
    );
    await expect(
      commerce.completeConnectOAuth(
        { idempotencyKey: idem(), code, state: await link(P) },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/already connected to another academy/),
    });
    expect(await commerce.connectStatus({ authData: P.finance })).toMatchObject({
      connected: false,
    });
  });

  it("needs finance.manage and an https redirect", async () => {
    await expect(
      commerce.startConnectOAuth(
        { redirectUri: "https://app.academorix.test/settings/pay" },
        { authData: P.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.startConnectOAuth({ redirectUri: "http://evil.example/x" }, { authData: P.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

/*
 * Audit 1, B2: a succeeded card payment is never acknowledged and dropped. Missing row of ours →
 * 5xx so the provider retries (then an alert after six hours); an invoice that cannot take the
 * money → wallet credit + a finance alert, 200.
 */
describe("a succeeded payment that cannot be matched (audit 1, B2)", () => {
  const send = (account: string, object: Record<string, unknown>, createdAgoMs = 0) => {
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type: "payment_intent.succeeded",
      account,
      created: Math.floor((Date.now() - createdAgoMs) / 1000),
      data: {
        object: { object: "payment_intent", currency: "aed", status: "succeeded", ...object },
      },
    });
    return handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
  };
  const alerts = async (w: World, ref: string) =>
    withTenant(await getOrm(), w.owner, (em) =>
      em.execute<{ kind: string; amount_minor: string }[]>(
        `SELECT kind, amount_minor::text FROM finance_alerts WHERE provider_ref = ?`,
        [ref],
      ),
    );

  it("our row id in the metadata but no row yet: 5xx so the provider retries; older than six hours: an alert", async () => {
    const ref = await accountRef(A);
    const piRef = `pi_late_${randomBytes(6).toString("hex")}`;
    const metadata = { tenant_id: A.tenantId, payment_intent_id: newPublicId("paymentIntent") };
    expect(await send(ref, { id: piRef, amount: 5_000, metadata })).toMatchObject({ status: 503 });
    // Nothing was recorded, so the same delivery can be processed again.
    expect(await alerts(A, piRef)).toHaveLength(0);
    expect(await send(ref, { id: piRef, amount: 5_000, metadata }, 7 * 3_600_000)).toMatchObject({
      status: 200,
      outcome: "ignored",
    });
    expect(await alerts(A, piRef)).toEqual([{ kind: "unmatched_payment", amount_minor: "5000" }]);
  });

  it("an intent with no mark of ours on the academy's own account stays ignored", async () => {
    const ref = await accountRef(A);
    expect(
      await send(ref, {
        id: `pi_dash_${randomBytes(6).toString("hex")}`,
        amount: 5_000,
        metadata: {},
      }),
    ).toMatchObject({ status: 200, outcome: "ignored" });
  });

  it("the webhook that beats the provider answer binds the row by our id (the row exists first)", async () => {
    const ref = await accountRef(A);
    const kit = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Race kit",
        description: "x",
        priceMinor: 10_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: A.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: kit.id, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    );
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: A.family },
    );
    // Put the row back as it is between commit and the provider's answer.
    await withTenant(await getOrm(), A.owner, (em) =>
      em.execute(
        `UPDATE payment_intents SET provider_ref = 'pending:' || id, status = 'creating' WHERE id = (SELECT id FROM payment_intents WHERE provider_ref = ?)`,
        [paid.paymentIntent!.providerRef],
      ),
    );
    const piRef = `pi_race_${randomBytes(6).toString("hex")}`;
    expect(
      await send(ref, {
        id: piRef,
        amount: 10_500,
        metadata: { tenant_id: A.tenantId, payment_intent_id: paid.paymentIntent!.id },
      }),
    ).toMatchObject({ status: 200, outcome: "applied" });
    expect((await commerce.order({ id: o.id }, { authData: A.family })).status).toBe("paid");
  });

  it("an invoice paid another way: the card money becomes wallet credit and an alert, never dropped", async () => {
    const ref = await accountRef(A);
    const kit = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Overlap kit",
        description: "x",
        priceMinor: 10_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: A.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: kit.id, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    );
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: A.family },
    );
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "cash", reference: "OVERLAP-1" },
      { authData: A.frontDesk },
    );
    const before = (await commerce.wallet({}, { authData: A.family })).balance.amountMinor;
    expect(
      await send(ref, {
        id: paid.paymentIntent!.providerRef,
        amount: 10_500,
        metadata: { tenant_id: A.tenantId, invoice_id: paid.invoice.id },
      }),
    ).toMatchObject({ status: 200, outcome: "applied" });
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(
      before + 10_500,
    );
    expect(await alerts(A, paid.paymentIntent!.providerRef)).toEqual([
      { kind: "overpayment_credited", amount_minor: "10500" },
    ]);
    const list = await commerce.financeAlerts({ authData: A.finance });
    expect(list.alerts.some((x) => x.providerRef === paid.paymentIntent!.providerRef)).toBe(true);
    const summary = await commerce.adminLedgerSummary({ authData: A.finance });
    for (const x of summary.summaries) expect(x.net.amountMinor).toBe(0);
  });

  it("a payment in another currency than its invoice's is not applied: an alert, no money moved (F-09)", async () => {
    const ref = await accountRef(A);
    const kit = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Currency kit",
        description: "x",
        priceMinor: 10_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: A.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: kit.id, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    );
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: A.family },
    );
    const before = (await commerce.wallet({}, { authData: A.family })).balance.amountMinor;
    const evt = {
      id: paid.paymentIntent!.providerRef,
      amount: 10_500,
      currency: "usd",
      metadata: { tenant_id: A.tenantId, invoice_id: paid.invoice.id },
    };
    expect(await send(ref, evt)).toMatchObject({ status: 200, outcome: "ignored" });
    // A redelivery (a new event id) raises nothing twice.
    expect(await send(ref, evt)).toMatchObject({ status: 200, outcome: "ignored" });
    expect((await commerce.order({ id: o.id }, { authData: A.family })).status).not.toBe("paid");
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(before);
    expect(await alerts(A, paid.paymentIntent!.providerRef)).toEqual([
      { kind: "currency_mismatch", amount_minor: "10500" },
    ]);
    for (const x of (await commerce.adminLedgerSummary({ authData: A.finance })).summaries)
      expect(x.net.amountMinor).toBe(0);
  });
});

/*
 * Review blocker 1: card money credited to the wallet (the invoice could not take it) and then
 * refunded in the Stripe dashboard comes off the wallet lot; it is not a refund of the invoice.
 */
describe("a dashboard refund of an unapplied card payment (review blocker 1)", () => {
  const post = (type: string, account: string, object: Record<string, unknown>) => {
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type,
      account,
      created: Math.floor(Date.now() / 1000),
      data: { object },
    });
    return handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
  };
  async function overlap() {
    const ref = await accountRef(A);
    const kit = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: `Refund overlap ${randomBytes(3).toString("hex")}`,
        description: "x",
        priceMinor: 10_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: A.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: kit.id, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    );
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: A.family },
    );
    await commerce.recordDeskPayment(
      {
        idempotencyKey: idem(),
        id: o.id,
        method: "cash",
        reference: `OV-${randomBytes(3).toString("hex")}`,
      },
      { authData: A.frontDesk },
    );
    const pi = paid.paymentIntent!.providerRef;
    await post("payment_intent.succeeded", ref, {
      id: pi,
      object: "payment_intent",
      amount: 10_500,
      currency: "aed",
      metadata: { tenant_id: A.tenantId, invoice_id: paid.invoice.id },
    });
    return { ref, pi, invoiceId: paid.invoice.id, orderId: o.id };
  }
  const refundedEvent = (ref: string, pi: string) =>
    post("charge.refunded", ref, {
      id: `ch_${randomBytes(6).toString("hex")}`,
      object: "charge",
      payment_intent: pi,
      refunds: {
        data: [
          {
            id: `re_${randomBytes(6).toString("hex")}`,
            object: "refund",
            amount: 10_500,
            currency: "aed",
            status: "succeeded",
            payment_intent: pi,
          },
        ],
      },
    });
  const refundedEventWith = (ref: string, pi: string, id: string, status: string) =>
    post(status === "succeeded" ? "refund.created" : "refund.updated", ref, {
      id,
      object: "refund",
      amount: 10_500,
      currency: "aed",
      status,
      payment_intent: pi,
    });
  const creditNotes = async (invoiceId: string) =>
    Number(
      (
        await withTenant(await getOrm(), A.owner, (em) =>
          em.execute<{ n: string }[]>(
            `SELECT COUNT(*)::text AS n FROM credit_notes WHERE invoice_id = (SELECT id FROM invoices WHERE id = ?)`,
            [fromPublicId("invoice", invoiceId)],
          ),
        )
      )[0]!.n,
    );

  it("takes it off the wallet lot: no credit note, the cash sale keeps its revenue, the books net to zero", async () => {
    const x = await overlap();
    const before = (await commerce.wallet({}, { authData: A.family })).balance.amountMinor;
    expect(before).toBeGreaterThanOrEqual(10_500);
    expect(await refundedEvent(x.ref, x.pi)).toMatchObject({ outcome: "applied" });
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(
      before - 10_500,
    );
    expect(await creditNotes(x.invoiceId)).toBe(0);
    for (const s of (await commerce.adminLedgerSummary({ authData: A.finance })).summaries)
      expect(s.net.amountMinor).toBe(0);
  });

  /** A card payment bigger than the invoice: 10,500 on the invoice, 5,250 over (a wallet lot). */
  async function overpaid() {
    const ref = await accountRef(A);
    const kit = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: `Split ${randomBytes(3).toString("hex")}`,
        description: "x",
        priceMinor: 10_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: A.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: kit.id, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    );
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: A.family },
    );
    const pi = paid.paymentIntent!.providerRef;
    const walletBefore = (await commerce.wallet({}, { authData: A.family })).balance.amountMinor;
    await post("payment_intent.succeeded", ref, {
      id: pi,
      object: "payment_intent",
      amount: 15_750,
      currency: "aed",
      metadata: { tenant_id: A.tenantId, invoice_id: paid.invoice.id },
    });
    return { ref, pi, invoiceId: paid.invoice.id, walletBefore };
  }
  const refundEvt = (
    type: string,
    ref: string,
    pi: string,
    id: string,
    amount: number,
    status = "succeeded",
  ) =>
    post(type, ref, {
      id,
      object: "refund",
      amount,
      currency: "aed",
      status,
      payment_intent: pi,
    });
  const cashOfCardMoney = async (invoiceId: string) =>
    Number(
      (
        await withTenant(await getOrm(), A.owner, (em) =>
          em.execute<{ s: string }[]>(
            `SELECT COALESCE(SUM(e.amount_minor), 0)::text AS s
               FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
              WHERE t.invoice_id = ? AND e.account = 'cash'
                AND t.kind IN ('card_payment', 'wallet_adjustment', 'refund_to_card')`,
            [fromPublicId("invoice", invoiceId)],
          ),
        )
      )[0]!.s,
    );

  it("a second dashboard refund of the same payment: the lot first, then the invoice part (A1)", async () => {
    const x = await overpaid();
    expect(
      await refundEvt("refund.created", x.ref, x.pi, `re_${randomBytes(5).toString("hex")}`, 5_250),
    ).toMatchObject({ outcome: "applied" });
    // The lot is covered; the rest of the payment is the invoice's, not "credit spent".
    expect(
      await refundEvt(
        "refund.created",
        x.ref,
        x.pi,
        `re_${randomBytes(5).toString("hex")}`,
        10_500,
      ),
    ).toMatchObject({ outcome: "applied" });
    expect(await creditNotes(x.invoiceId)).toBe(1);
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(
      x.walletBefore,
    );
    expect(await cashOfCardMoney(x.invoiceId)).toBe(0); // 15,750 in, 5,250 + 10,500 out
    const spent = (await commerce.financeAlerts({ authData: A.finance })).alerts.filter(
      (a) => a.providerRef === x.pi && a.detail.includes("already spent"),
    );
    expect(spent).toHaveLength(0);
    for (const s of (await commerce.adminLedgerSummary({ authData: A.finance })).summaries)
      expect(s.net.amountMinor).toBe(0);
  });

  it("a wallet-credit refund that fails at Stripe gives the credit back, once (A2)", async () => {
    const x = await overpaid();
    const id = `re_${randomBytes(5).toString("hex")}`;
    await refundEvt("refund.created", x.ref, x.pi, id, 5_250);
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(
      x.walletBefore,
    );
    expect(await refundEvt("refund.updated", x.ref, x.pi, id, 5_250, "failed")).toMatchObject({
      outcome: "applied",
    });
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(
      x.walletBefore + 5_250,
    );
    // The same failure again (a new event id) returns nothing twice.
    await refundEvt("refund.updated", x.ref, x.pi, id, 5_250, "canceled");
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(
      x.walletBefore + 5_250,
    );
    for (const s of (await commerce.adminLedgerSummary({ authData: A.finance })).summaries)
      expect(s.net.amountMinor).toBe(0);
  });

  it("a refund retried after a failed one draws on the credit returned by the failure (B1)", async () => {
    const x = await overlap();
    const before = (await commerce.wallet({}, { authData: A.family })).balance.amountMinor;
    const first = `re_${randomBytes(5).toString("hex")}`;
    await refundedEventWith(x.ref, x.pi, first, "succeeded");
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(
      before - 10_500,
    );
    await refundedEventWith(x.ref, x.pi, first, "failed"); // Stripe could not return it: credit back
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(before);
    const retry = `re_${randomBytes(5).toString("hex")}`;
    expect(await refundedEventWith(x.ref, x.pi, retry, "succeeded")).toMatchObject({
      status: 200,
    });
    // The retried refund takes the returned credit: wallet down again, no "credit spent" alert,
    // no credit note against the cash-paid invoice.
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(
      before - 10_500,
    );
    expect(await creditNotes(x.invoiceId)).toBe(0);
    const spent = (await commerce.financeAlerts({ authData: A.finance })).alerts.filter(
      (a) => a.providerRef === x.pi && a.detail.includes("already spent"),
    );
    expect(spent).toHaveLength(0);
    for (const s of (await commerce.adminLedgerSummary({ authData: A.finance })).summaries)
      expect(s.net.amountMinor).toBe(0);
  });

  it("when the credit was already spent: a finance alert, nothing booked", async () => {
    const x = await overlap();
    const wallet = await commerce.wallet({}, { authData: A.family });
    // The family spends the whole wallet on another invoice first.
    await commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        amountMinor: -wallet.balance.amountMinor,
        source: "manual_adjustment",
        reason: "Spend the credit before the refund",
      },
      { authData: A.finance },
    );
    expect(await refundedEvent(x.ref, x.pi)).toMatchObject({ status: 200 });
    expect((await commerce.wallet({}, { authData: A.family })).balance.amountMinor).toBe(0);
    expect(await creditNotes(x.invoiceId)).toBe(0);
    const alerts = (await commerce.financeAlerts({ authData: A.finance })).alerts;
    expect(
      alerts.some(
        (a) =>
          a.kind === "overpayment_credited" &&
          a.providerRef === x.pi &&
          a.detail.includes("already spent"),
      ),
    ).toBe(true);
  });
});

/*
 * Audit 1, L2: a dispute moves the academy's Stripe balance, so it is booked: funds withdrawn
 * (Dr disputes, Cr cash), the dispute fee, and the reverse when the funds are reinstated on a win.
 */
describe("disputes post to the ledger (audit 1, L2)", () => {
  const sendEvent = (type: string, account: string, object: Record<string, unknown>) => {
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type,
      account,
      created: Math.floor(Date.now() / 1000),
      data: { object },
    });
    return handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
  };
  const cashSum = async () =>
    Number(
      (
        await withTenant(await getOrm(), A.owner, (em) =>
          em.execute<{ s: string }[]>(
            `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM ledger_entries WHERE account = 'cash'`,
          ),
        )
      )[0]!.s,
    );
  const sumOf = async (account: string) =>
    Number(
      (
        await withTenant(await getOrm(), A.owner, (em) =>
          em.execute<{ s: string }[]>(
            `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM ledger_entries WHERE account = ?`,
            [account],
          ),
        )
      )[0]!.s,
    );

  it("funds withdrawn lowers the balance by the amount and the fee; a win returns the amount", async () => {
    const ref = await accountRef(A);
    const kit = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Dispute kit",
        description: "x",
        priceMinor: 10_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: A.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: kit.id, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    );
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: A.family },
    );
    const pi = paid.paymentIntent!.providerRef;
    await sendEvent("payment_intent.succeeded", ref, {
      id: pi,
      object: "payment_intent",
      amount: 10_500,
      currency: "aed",
      metadata: { tenant_id: A.tenantId, invoice_id: paid.invoice.id },
    });
    const dp = `dp_${randomBytes(6).toString("hex")}`;
    const dispute = {
      id: dp,
      object: "dispute",
      amount: 10_500,
      currency: "aed",
      payment_intent: pi,
    };
    expect(await sendEvent("charge.dispute.created", ref, dispute)).toMatchObject({
      outcome: "applied",
    });
    const before = await cashSum();
    expect(
      await sendEvent("charge.dispute.funds_withdrawn", ref, {
        ...dispute,
        balance_transactions: [{ amount: -10_500, fee: 1_500, currency: "aed" }],
      }),
    ).toMatchObject({ outcome: "applied" });
    expect(await cashSum()).toBe(before - 10_500 - 1_500);
    expect(await sumOf("disputes")).toBeGreaterThanOrEqual(10_500);
    // The bank returned the money to the cardholder: nothing is refundable while it stays withdrawn.
    const tryRefund = () =>
      commerce.issueRefund(
        {
          idempotencyKey: idem(),
          orderId: o.id,
          amountMinor: 100,
          destination: "wallet",
          reason: "goodwill",
          note: "",
        },
        { authData: A.finance },
      );
    await expect(tryRefund()).rejects.toMatchObject({ code: "failed_precondition" });
    // A redelivery books nothing twice.
    await sendEvent("charge.dispute.funds_withdrawn", ref, dispute);
    expect(await cashSum()).toBe(before - 12_000);
    expect(
      (await commerce.financeAlerts({ authData: A.finance })).alerts.some(
        (x) => x.kind === "dispute_funds" && x.providerRef === dp,
      ),
    ).toBe(true);
    expect(await sendEvent("charge.dispute.funds_reinstated", ref, dispute)).toMatchObject({
      outcome: "applied",
    });
    expect(await cashSum()).toBe(before - 1_500); // the fee is not returned
    expect((await tryRefund()).status).toBe("processed"); // reinstated: refundable again
    for (const x of (await commerce.adminLedgerSummary({ authData: A.finance })).summaries)
      expect(x.net.amountMinor).toBe(0);
  });
});

describe("Stripe Connect is offered only where it is available (J-L8)", () => {
  it("a Saudi academy is refused before any provider call and told cards are not available yet", async () => {
    const S = await makeWorld("cnsa");
    const ents = await tenancy.businessEntities({ authData: S.owner });
    const root = ents.entities.find((e) => e.assignedScopeIds.includes(S.rootScopeId))!;
    await tenancy.updateBusinessEntity(
      {
        idempotencyKey: idem(),
        id: root.id,
        patch: { country: "SA", vatNumber: "310122393500003" },
      },
      { authData: S.owner },
    );
    expect(await commerce.connectStatus({ authData: S.finance })).toMatchObject({
      connected: false,
      cardsAvailable: false,
      connectCountries: ["AE"],
    });
    await expect(
      commerce.startConnectOnboarding({ ...urls, idempotencyKey: idem() }, { authData: S.finance }),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/not available in your country yet.*cash and bank transfer/),
    });
    await expect(
      commerce.startConnectOAuth(
        { redirectUri: "https://app.academorix.test/settings/pay" },
        { authData: S.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await commerce.connectStatus({ authData: S.finance })).toMatchObject({
      connected: false,
    });
  });

  it("a UAE academy sees cardsAvailable", async () => {
    const U = await makeWorld("cnae");
    expect(await commerce.connectStatus({ authData: U.finance })).toMatchObject({
      cardsAvailable: true,
    });
  });
});
