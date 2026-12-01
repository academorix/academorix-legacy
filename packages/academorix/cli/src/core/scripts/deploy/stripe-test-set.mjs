#!/usr/bin/env node
/**
 * Stripe test-mode transaction set (ACA-2560, Legal v2.2 T13; `apps/academorix/docs/src/internal/runbooks/stripe-test-set.md`).
 *
 * Runs, against Stripe TEST mode only, the transactions the v2.2 Terms (section 4 "fees", section 5
 * "family payments and refunds") and ADR 0006 describe, with the same request shapes the code sends
 * (`services/pay/commerce/src/modules/commerce/services/stripe.service.ts`, `services/platform/tenancy/src/modules/billing/services/billing-provider.service.ts`), and writes a
 * record (JSON + Markdown) that finance files with the Dashboard screenshots:
 *
 *   S1 merchant   a direct charge ON the academy's connected account with Academorix's
 *                 `application_fee_amount` (the academy is the merchant of record; no `transfer_data`)
 *   S2 refund     a full refund on the connected account with `refund_application_fee=true`:
 *                 Academorix's fee comes back, Stripe's processing fee does not
 *   S3 partial    a partial refund: a proportional part of the application fee comes back
 *   S4 chargeback a dispute (Stripe's dispute test card): amount and dispute fee are debited from
 *                 the academy's balance (`controller.fees.payer = account`)
 *   S5 payout     a payout from the academy's Stripe balance to its bank
 *   S6 recurring  a card saved for off-session use (SetupIntent `usage=off_session`), charged with
 *                 nobody present (the autopay / dunning shape), and a card that needs the payer's
 *                 authentication is refused off-session instead of being charged
 *   S7 plan       Academorix's own subscription on the platform account: an upgrade invoiced now
 *                 (`always_invoice`), a downgrade credited to the next invoice (`create_prorations`)
 *
 *   STRIPE_TEST_SECRET_KEY=<test key, set in your own shell, never typed into a file> \
 *     node packages/academorix/cli/src/core/scripts/deploy/stripe-test-set.mjs --account acct_... --out <folder>
 *   node packages/academorix/cli/src/core/scripts/deploy/stripe-test-set.mjs ... [--plan pro] [--currency aed] [--amount 10000]
 *     [--only S1,S2] [--format json]
 *
 * Safety: a key that is not a TEST key (`sk_test_` / `rk_test_`) is refused before any request, and
 * any answer with `livemode: true` stops the run. The key is never printed, logged or written. Test
 * cards only (Stripe's `pm_card_*` tokens), metadata carries the run id only: the record holds ids,
 * amounts and statuses, never a name, e-mail or card number.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Academorix Pay's fee per plan, in basis points. Mirrors `ACADEMY_PLANS[plan].payFeeBps`
 * (`packages/academorix/domain/src/core/billing/academy-plans.ts`); the test pins the two together.
 *
 * @type {Readonly<Record<string, number>>}
 */
export const PLAN_FEE_BPS = Object.freeze({ starter: 150, pro: 100, business: 75, enterprise: 50 });

/** The ADR 0006 decision 2 settings a connected account must carry. */
export const CONTROLLER_SETTINGS = Object.freeze({
  feesPayer: "account",
  lossesPayments: "stripe",
  requirementCollection: "stripe",
  dashboard: "full",
});

/** Every scenario of the set, in run order. */
export const SCENARIOS = Object.freeze(["S1", "S2", "S3", "S4", "S5", "S6", "S7"]);

/** Stripe's test PaymentMethod tokens used by the set (test mode only; no card number is typed). */
export const TEST_CARDS = Object.freeze({
  /** Visa whose funds are available at once (so a payout can follow in the same run). */
  available: "pm_card_bypassPending",
  visa: "pm_card_visa",
  /** Disputed as fraudulent right after the charge succeeds. */
  dispute: "pm_card_createDispute",
  /** Always asks for 3-D Secure, so an off-session charge must fail. */
  authRequired: "pm_card_authenticationRequired",
});

/** An error the set raises itself: a code and a short message, never a key or a request. */
export class TestSetError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = "TestSetError";
    this.code = code;
  }
}

/**
 * The mode a Stripe key is for, from its prefix only.
 *
 * @param {unknown} key
 * @returns {"test" | "live" | null}
 */
export function keyMode(key) {
  if (typeof key !== "string") return null;
  if (/^(sk|rk)_test_[A-Za-z0-9]+$/.test(key)) return "test";
  if (/^(sk|rk)_live_[A-Za-z0-9]+$/.test(key)) return "live";
  return null;
}

/**
 * Refuse anything that is not a Stripe TEST secret or restricted key.
 *
 * @param {unknown} key
 * @returns {string}
 */
export function assertTestKey(key) {
  const mode = keyMode(key);
  if (mode === "live")
    throw new TestSetError(
      "live_key_refused",
      "a live key is refused: the set runs in test mode only",
    );
  if (mode !== "test")
    throw new TestSetError(
      "no_test_key",
      "STRIPE_TEST_SECRET_KEY must hold a Stripe test key (sk_test_ or rk_test_)",
    );
  return /** @type {string} */ (key);
}

/**
 * Academorix Pay's application fee: `bps` of the amount, rounded half up, never above the amount.
 * The same rule as `academorixPayFee` in `@academorix/domain` (`commerce/ledger.ts`) for two-decimal
 * currencies.
 *
 * @param {number} amountMinor
 * @param {number} bps
 */
export function applicationFee(amountMinor, bps) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0)
    throw new TestSetError(
      "bad_amount",
      "the amount must be a non-negative integer in minor units",
    );
  return Math.min(amountMinor, Math.floor((amountMinor * bps + 5_000) / 10_000));
}

/**
 * The share of the application fee a partial refund gives back, rounded down (the ledger's
 * `refundedApplicationFee` rule).
 *
 * @param {number} feeMinor
 * @param {number} chargeMinor
 * @param {number} refundMinor
 */
export function proportionalFeeRefund(feeMinor, chargeMinor, refundMinor) {
  if (feeMinor === 0 || chargeMinor === 0) return 0;
  return Math.min(feeMinor, Math.floor((feeMinor * refundMinor) / chargeMinor));
}

/**
 * Stripe's form encoding, with nested objects as `a[b]` keys; `undefined` / `null` are left out.
 *
 * @param {Record<string, unknown>} params
 * @returns {string}
 */
export function form(params) {
  const out = new URLSearchParams();
  const add = (/** @type {string} */ k, /** @type {unknown} */ v) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => add(`${k}[${i}]`, x));
      return;
    }
    if (typeof v === "object") {
      for (const [kk, vv] of Object.entries(/** @type {Record<string, unknown>} */ (v)))
        add(`${k}[${kk}]`, vv);
      return;
    }
    out.append(k, String(v));
  };
  for (const [k, v] of Object.entries(params)) add(k, v);
  return out.toString();
}

/**
 * True when the answer, or any object listed in it, says it is live.
 *
 * @param {unknown} json
 */
export function anyLive(json) {
  if (!json || typeof json !== "object") return false;
  const o = /** @type {Record<string, unknown>} */ (json);
  if (o.livemode === true) return true;
  if (Array.isArray(o.data)) return o.data.some((x) => anyLive(x));
  return false;
}

/**
 * A minimal Stripe REST client for the set. Every request carries the test key; a request on a
 * connected account carries `Stripe-Account`. An answer in live mode stops the run.
 *
 * @param {{ key: string, fetchImpl?: typeof fetch, base?: string }} p
 */
export function createClient({ key, fetchImpl = fetch, base = "https://api.stripe.com/v1" }) {
  assertTestKey(key);
  /** @type {Array<{ method: string, path: string, account: string | null, idempotencyKey: string | null, body: string | null }>} */
  const log = [];
  /**
   * @param {"GET" | "POST" | "DELETE"} method
   * @param {string} path
   * @param {{ params?: Record<string, unknown>, account?: string | null, idempotencyKey?: string }} [o]
   */
  async function request(method, path, o = {}) {
    const body = method === "POST" ? form(o.params ?? {}) : null;
    const query = method !== "POST" && o.params ? form(o.params) : "";
    const url = `${base}/${path}${query ? `?${query}` : ""}`;
    /** @type {Record<string, string>} */
    const headers = { authorization: `Bearer ${key}` };
    if (method === "POST") headers["content-type"] = "application/x-www-form-urlencoded";
    if (o.idempotencyKey) headers["idempotency-key"] = o.idempotencyKey;
    if (o.account) headers["stripe-account"] = o.account;
    log.push({
      method,
      path,
      account: o.account ?? null,
      idempotencyKey: o.idempotencyKey ?? null,
      body,
    });
    const r = await fetchImpl(url, { method, headers, ...(body !== null ? { body } : {}) });
    /** @type {any} */
    let json;
    try {
      json = await r.json();
    } catch {
      throw new TestSetError(
        "bad_answer",
        `${method} ${path}: the answer was not JSON (${r.status})`,
      );
    }
    if (anyLive(json))
      throw new TestSetError(
        "live_answer",
        `${method} ${path}: Stripe answered in live mode; stopped`,
      );
    if (!r.ok) {
      const e = json?.error ?? {};
      const err = new TestSetError(
        String(e.decline_code ?? e.code ?? `http_${r.status}`),
        `${method} ${path}: ${e.type ?? "error"} ${e.decline_code ?? e.code ?? r.status}`,
      );
      /** @type {any} */ (err).status = r.status;
      /** @type {any} */ (err).paymentIntent = e.payment_intent
        ? { id: e.payment_intent.id, status: e.payment_intent.status }
        : null;
      throw err;
    }
    return json;
  }
  return {
    log,
    /** @param {string} path @param {Record<string, unknown>} params @param {{ account?: string | null, idempotencyKey: string }} o */
    post: (path, params, o) => request("POST", path, { params, ...o }),
    /** @param {string} path @param {Record<string, unknown>} [params] @param {{ account?: string | null }} [o] */
    get: (path, params, o = {}) => request("GET", path, { params, ...o }),
    /** @param {string} path @param {{ account?: string | null }} [o] */
    del: (path, o = {}) => request("DELETE", path, o),
  };
}

/**
 * @typedef {{ name: string, ok: boolean, detail: string }} Check
 * @typedef {{ id: string, title: string, proves: string, status: "pass" | "fail" | "skipped",
 *   objects: Record<string, string | number | boolean | null>, checks: Check[], note?: string,
 *   screenshots: string[] }} ScenarioResult
 */

/** @param {string} name @param {boolean} ok @param {string} detail @returns {Check} */
const check = (name, ok, detail) => ({ name, ok, detail });

/** @param {Check[]} checks @returns {"pass" | "fail"} */
const verdict = (checks) => (checks.every((c) => c.ok) ? "pass" : "fail");

/** @param {any} x @returns {any} */
const obj = (x) => (x && typeof x === "object" ? x : null);

/** Stripe's fee lines of a balance transaction, summed per type. @param {any} bt */
function feeByType(bt) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const f of bt?.fee_details ?? []) out[f.type] = (out[f.type] ?? 0) + Number(f.amount ?? 0);
  return out;
}

/**
 * Run the set. Pure orchestration over `client`: no file, no clock but `now`, no sleep but `sleep`.
 *
 * @param {{
 *   client: ReturnType<typeof createClient>,
 *   account: string,
 *   runId: string,
 *   plan?: string,
 *   currency?: string,
 *   amountMinor?: number,
 *   only?: readonly string[],
 *   sleep?: (ms: number) => Promise<void>,
 *   disputePolls?: number,
 *   now?: () => Date,
 * }} p
 */
export async function runSet(p) {
  const {
    client,
    account,
    runId,
    plan = "pro",
    currency = "aed",
    amountMinor = 10_000,
    only = SCENARIOS,
    sleep = (ms) => new Promise((res) => setTimeout(res, ms)),
    disputePolls = 10,
    now = () => new Date(),
  } = p;
  if (!/^acct_[A-Za-z0-9]+$/.test(account ?? ""))
    throw new TestSetError("bad_account", "--account must be a connected account id (acct_...)");
  if (!(plan in PLAN_FEE_BPS)) throw new TestSetError("bad_plan", `unknown plan ${plan}`);
  if (!/^[a-z]{3}$/.test(currency))
    throw new TestSetError("bad_currency", "--currency is ISO 4217");
  const bps = PLAN_FEE_BPS[plan];
  const fee = applicationFee(amountMinor, bps);
  const startedAt = now().toISOString();
  const idem = (/** @type {string} */ step) => `t13-${runId}-${step}`;
  const metadata = { t13_run: runId };

  /** @type {ScenarioResult[]} */
  const results = [];
  const want = new Set(only);

  // The account itself: ADR 0006 decision 2 settings and charges enabled.
  const acct = await client.get(`accounts/${account}`);
  const ctl = obj(acct.controller) ?? {};
  const accountChecks = [
    check("test mode", acct.livemode !== true, `livemode=${acct.livemode}`),
    check(
      "fees payer is the academy",
      ctl.fees?.payer === CONTROLLER_SETTINGS.feesPayer,
      `controller.fees.payer=${ctl.fees?.payer}`,
    ),
    check(
      "Stripe carries losses",
      ctl.losses?.payments === CONTROLLER_SETTINGS.lossesPayments,
      `controller.losses.payments=${ctl.losses?.payments}`,
    ),
    check(
      "Stripe collects requirements",
      ctl.requirement_collection === CONTROLLER_SETTINGS.requirementCollection,
      `controller.requirement_collection=${ctl.requirement_collection}`,
    ),
    check(
      "full Dashboard",
      ctl.stripe_dashboard?.type === CONTROLLER_SETTINGS.dashboard,
      `controller.stripe_dashboard.type=${ctl.stripe_dashboard?.type}`,
    ),
    check(
      "charges enabled",
      acct.charges_enabled === true,
      `charges_enabled=${acct.charges_enabled}`,
    ),
  ];

  /**
   * A direct charge exactly as `createPaymentIntent` sends it, confirmed with a test card.
   *
   * @param {string} step
   * @param {string} card
   * @param {{ customer?: string, offSession?: boolean }} [o]
   */
  const directCharge = (step, card, o = {}) =>
    client.post(
      "payment_intents",
      {
        amount: amountMinor,
        currency,
        payment_method: card,
        customer: o.customer,
        confirm: true,
        off_session: o.offSession ? true : undefined,
        application_fee_amount: fee || undefined,
        metadata,
        "expand[]": "latest_charge.balance_transaction",
      },
      { account, idempotencyKey: idem(step) },
    );

  if (want.has("S1")) {
    const pi = await directCharge("s1-charge", TEST_CARDS.available);
    const ch = obj(pi.latest_charge) ?? {};
    const fees = feeByType(obj(ch.balance_transaction));
    const checks = [
      ...accountChecks,
      check("payment succeeded", pi.status === "succeeded", `status=${pi.status}`),
      check(
        "charge lives on the academy's account",
        typeof pi.id === "string" && !pi.transfer_data && !pi.on_behalf_of,
        `transfer_data=${pi.transfer_data ? "set" : "none"}, on_behalf_of=${pi.on_behalf_of ?? "none"}`,
      ),
      check(
        "Academorix fee is the plan rate",
        ch.application_fee_amount === fee,
        `application_fee_amount=${ch.application_fee_amount}, expected ${fee} (${bps} bps of ${amountMinor})`,
      ),
      check(
        "Stripe's processing fee is charged to the academy",
        (fees.stripe_fee ?? 0) > 0,
        `stripe_fee=${fees.stripe_fee ?? 0}, application_fee=${fees.application_fee ?? 0}`,
      ),
    ];
    results.push({
      id: "S1",
      title: "Direct charge, academy is the merchant",
      proves:
        "Terms s.5 (academy is the merchant; gateway fees follow provider terms); ADR 0006 decisions 1-3",
      status: verdict(checks),
      objects: {
        paymentIntent: pi.id ?? null,
        charge: ch.id ?? null,
        applicationFee: typeof ch.application_fee === "string" ? ch.application_fee : null,
        amount: amountMinor,
        applicationFeeAmount: ch.application_fee_amount ?? null,
        stripeFee: fees.stripe_fee ?? null,
        statementDescriptor: ch.calculated_statement_descriptor ?? null,
      },
      checks,
      screenshots: [
        "Platform Dashboard (test) > Connected accounts > the account > Payments > the charge (merchant, fee)",
        "Platform Dashboard (test) > Collected fees > the application fee",
      ],
    });
  }

  if (want.has("S2")) {
    const pi = await directCharge("s2-charge", TEST_CARDS.available);
    const ch = obj(pi.latest_charge) ?? {};
    const re = await client.post(
      "refunds",
      {
        payment_intent: pi.id,
        amount: amountMinor,
        refund_application_fee: true,
        metadata,
        "expand[]": "balance_transaction",
      },
      { account, idempotencyKey: idem("s2-refund") },
    );
    const af =
      typeof ch.application_fee === "string"
        ? await client.get(`application_fees/${ch.application_fee}`)
        : null;
    const reBt = obj(re.balance_transaction) ?? {};
    const stripeFee = feeByType(obj(ch.balance_transaction)).stripe_fee ?? 0;
    const checks = [
      check("refund succeeded", re.status === "succeeded", `status=${re.status}`),
      check(
        "Academorix fee returned in full",
        af?.amount_refunded === fee,
        `application fee amount_refunded=${af?.amount_refunded ?? "unknown"}, fee ${fee}`,
      ),
      check(
        "Stripe's processing fee is not returned",
        Number(reBt.fee ?? 0) === 0 && stripeFee > 0,
        `refund balance transaction fee=${reBt.fee ?? "unknown"}; original stripe_fee=${stripeFee} kept`,
      ),
    ];
    results.push({
      id: "S2",
      title: "Full refund on the academy's account",
      proves:
        "Terms s.5 (refunds; gateway fees follow provider terms; transaction fee); ADR 0006 decision 4",
      status: verdict(checks),
      objects: {
        paymentIntent: pi.id ?? null,
        refund: re.id ?? null,
        applicationFee: af?.id ?? null,
        applicationFeeRefunded: af?.amount_refunded ?? null,
        stripeFeeKept: stripeFee,
      },
      checks,
      note:
        "Code refunds Academorix's fee on an in-app refund (refund_application_fee=true). Terms v2.2 s.5 says the " +
        "transaction fee is generally not refundable after a processed payment: an owner/counsel decision (L09).",
      screenshots: [
        "Connected account > Payments > the charge > Refunds",
        "Platform Dashboard (test) > Collected fees > the fee > refunded",
      ],
    });
  }

  if (want.has("S3")) {
    const pi = await directCharge("s3-charge", TEST_CARDS.available);
    const ch = obj(pi.latest_charge) ?? {};
    const part = Math.floor(amountMinor / 2);
    const re = await client.post(
      "refunds",
      { payment_intent: pi.id, amount: part, refund_application_fee: true, metadata },
      { account, idempotencyKey: idem("s3-refund") },
    );
    const af =
      typeof ch.application_fee === "string"
        ? await client.get(`application_fees/${ch.application_fee}`)
        : null;
    const ours = proportionalFeeRefund(fee, amountMinor, part);
    const theirs = Number(af?.amount_refunded ?? NaN);
    const checks = [
      check(
        "partial refund succeeded",
        re.status === "succeeded",
        `status=${re.status}, amount=${part}`,
      ),
      check(
        "a proportional part of the fee is returned",
        Number.isFinite(theirs) && Math.abs(theirs - ours) <= 1,
        `Stripe returned ${Number.isFinite(theirs) ? theirs : "unknown"}; ledger books ${ours} (rounded down)`,
      ),
    ];
    results.push({
      id: "S3",
      title: "Partial refund",
      proves:
        "ADR 0006 decision 4 (proportional fee on a partial refund; ledger refundedApplicationFee)",
      status: verdict(checks),
      objects: {
        paymentIntent: pi.id ?? null,
        refund: re.id ?? null,
        refundAmount: part,
        applicationFeeRefunded: Number.isFinite(theirs) ? theirs : null,
        ledgerFeeRefund: ours,
      },
      checks,
      screenshots: ["Connected account > Payments > the charge > partial refund"],
    });
  }

  if (want.has("S4")) {
    const pi = await directCharge("s4-charge", TEST_CARDS.dispute);
    const chargeId = obj(pi.latest_charge)?.id ?? pi.latest_charge;
    /** @type {any} */
    let dispute = null;
    for (let i = 0; i < disputePolls && !dispute; i++) {
      const list = await client.get("disputes", { charge: chargeId }, { account });
      dispute = list.data?.[0] ?? null;
      if (!dispute) await sleep(2_000);
    }
    const bts = dispute?.balance_transactions ?? [];
    const debited = bts.reduce((s, /** @type {any} */ b) => s + Number(b.amount ?? 0), 0);
    const disputeFee = bts.reduce((s, /** @type {any} */ b) => s + Number(b.fee ?? 0), 0);
    const checks = [
      check("charge succeeded", pi.status === "succeeded", `status=${pi.status}`),
      check(
        "dispute opened",
        !!dispute,
        dispute ? `status=${dispute.status}, reason=${dispute.reason}` : "none after polling",
      ),
      check(
        "disputed amount debited from the academy's balance",
        debited < 0,
        `balance transactions on the connected account: amount ${debited}`,
      ),
      check("dispute fee charged to the academy", disputeFee > 0, `dispute fee ${disputeFee}`),
    ];
    results.push({
      id: "S4",
      title: "Chargeback (dispute)",
      proves:
        "Terms s.5 (chargebacks allocated under the payment arrangement); ADR 0006 decision 5 (academy's dispute)",
      status: verdict(checks),
      objects: {
        paymentIntent: pi.id ?? null,
        charge: typeof chargeId === "string" ? chargeId : null,
        dispute: dispute?.id ?? null,
        disputeStatus: dispute?.status ?? null,
        debited,
        disputeFee,
      },
      checks,
      note: "The academy answers the dispute in its own Stripe Dashboard; nothing is sent to Stripe from Academorix.",
      screenshots: ["Connected account > Disputes > the dispute (amount, fee, needs response)"],
    });
  }

  if (want.has("S5")) {
    const fresh = await client.get(`accounts/${account}`);
    const interval = fresh.settings?.payouts?.schedule?.interval ?? null;
    const bal = await client.get("balance", undefined, { account });
    const available = (bal.available ?? [])
      .filter((/** @type {any} */ b) => b.currency === currency)
      .reduce((s, /** @type {any} */ b) => s + Number(b.amount ?? 0), 0);
    /** @type {any} */
    let payout = null;
    let how = "";
    if (interval === "manual" && available > 0) {
      payout = await client.post(
        "payouts",
        { amount: available, currency, metadata },
        { account, idempotencyKey: idem("s5-payout") },
      );
      how = `manual payout of the available ${available}`;
    } else {
      const list = await client.get("payouts", { limit: 1 }, { account });
      payout = list.data?.[0] ?? null;
      how = `schedule ${interval ?? "unknown"}: the newest payout`;
    }
    const checks = payout
      ? [
          check(
            "payout from the academy's balance",
            payout.amount > 0,
            `${how}: ${payout.amount} ${payout.currency}`,
          ),
          check(
            "payout is not failed",
            payout.status !== "failed" && payout.status !== "canceled",
            `status=${payout.status}`,
          ),
        ]
      : [];
    results.push({
      id: "S5",
      title: "Payout to the academy's bank",
      proves:
        "Terms s.5 (payouts through the payment partner); ADR 0006 decision 6 (merchant wallet)",
      status: payout ? verdict(checks) : "skipped",
      objects: {
        payout: payout?.id ?? null,
        payoutStatus: payout?.status ?? null,
        payoutAmount: payout?.amount ?? null,
        schedule: interval,
        availableBefore: available,
      },
      checks,
      ...(payout
        ? {}
        : {
            note:
              `No payout yet (${how}, available ${available}). Set the test account's payout schedule to manual, ` +
              "or wait for the automatic payout, and run --only S5 again.",
          }),
      screenshots: ["Connected account > Balances > Payouts > the payout"],
    });
  }

  if (want.has("S6")) {
    const cus = await client.post(
      "customers",
      { metadata },
      { account, idempotencyKey: idem("s6-customer") },
    );
    const si = await client.post(
      "setup_intents",
      {
        customer: cus.id,
        usage: "off_session",
        payment_method: TEST_CARDS.visa,
        "payment_method_types[]": "card",
        confirm: true,
        metadata,
      },
      { account, idempotencyKey: idem("s6-setup") },
    );
    const pm = typeof si.payment_method === "string" ? si.payment_method : si.payment_method?.id;
    const pi = await directCharge("s6-offsession", pm, { customer: cus.id, offSession: true });
    // A card that always asks for 3-D Secure: saved, then charged with nobody present.
    const cus2 = await client.post(
      "customers",
      { metadata },
      { account, idempotencyKey: idem("s6-customer-sca") },
    );
    const pm2 = await client.post(
      `payment_methods/${TEST_CARDS.authRequired}/attach`,
      { customer: cus2.id },
      { account, idempotencyKey: idem("s6-attach-sca") },
    );
    /** @type {any} */
    let refused = null;
    try {
      const pi2 = await directCharge("s6-offsession-sca", pm2.id, {
        customer: cus2.id,
        offSession: true,
      });
      refused = { code: null, status: pi2.status, paymentIntent: pi2.id };
    } catch (e) {
      if (!(e instanceof TestSetError)) throw e;
      refused = {
        code: e.code,
        status: /** @type {any} */ (e).paymentIntent?.status ?? null,
        paymentIntent: /** @type {any} */ (e).paymentIntent?.id ?? null,
      };
    }
    const checks = [
      check(
        "card saved for off-session use",
        si.status === "succeeded" && si.usage === "off_session",
        `setup status=${si.status}, usage=${si.usage}`,
      ),
      check(
        "saved card charged with nobody present",
        pi.status === "succeeded",
        `status=${pi.status}`,
      ),
      check(
        "a card needing the payer's authentication is not charged off-session",
        refused.code === "authentication_required" && refused.status !== "succeeded",
        `code=${refused.code}, status=${refused.status}`,
      ),
    ];
    results.push({
      id: "S6",
      title: "Recurring card authorisation (autopay)",
      proves:
        "Terms s.4 (recurring billing only where expressly disclosed and accepted); the autopay consent the app records",
      status: verdict(checks),
      objects: {
        setupIntent: si.id ?? null,
        paymentMethod: pm ?? null,
        offSessionPaymentIntent: pi.id ?? null,
        authRequiredPaymentIntent: refused.paymentIntent,
        authRequiredCode: refused.code,
      },
      checks,
      note:
        "The payer's consent itself is recorded in the app (PUT /commerce/payment-methods/:id/autopay, audit " +
        "setAutopay, the heads-up before the first charge); screenshot it from the sandbox academy.",
      screenshots: [
        "Connected account > Customers > the customer > saved card (off-session)",
        "Connected account > Payments > the off-session charge and the authentication_required one",
        "Sandbox academy app > Payment methods > autopay switched on (consent text) and the audit entry",
      ],
    });
  }

  if (want.has("S7")) {
    const price = async (/** @type {string} */ id, /** @type {number} */ unitAmount) => {
      const lookup = `t13_test_${id}_monthly_${currency}`;
      const found = await client.get("prices", { active: true, limit: 1, "lookup_keys[]": lookup });
      if (found.data?.[0]) return found.data[0];
      return client.post(
        "prices",
        {
          currency,
          unit_amount: unitAmount,
          lookup_key: lookup,
          recurring: { interval: "month" },
          product_data: { name: `T13 test ${id}` },
          metadata,
        },
        { idempotencyKey: idem(`s7-price-${id}`) },
      );
    };
    const low = await price("starter", 30_000);
    const high = await price("pro", 60_000);
    const cus = await client.post(
      "customers",
      {
        payment_method: TEST_CARDS.visa,
        invoice_settings: { default_payment_method: TEST_CARDS.visa },
        metadata,
      },
      { idempotencyKey: idem("s7-customer") },
    );
    const sub = await client.post(
      "subscriptions",
      { customer: cus.id, items: [{ price: low.id }], metadata },
      { idempotencyKey: idem("s7-subscribe") },
    );
    const itemId = sub.items?.data?.[0]?.id;
    const firstInvoice =
      typeof sub.latest_invoice === "string"
        ? sub.latest_invoice
        : (sub.latest_invoice?.id ?? null);
    const up = await client.post(
      `subscriptions/${sub.id}`,
      {
        items: [{ id: itemId, price: high.id }],
        proration_behavior: "always_invoice",
        "expand[]": "latest_invoice",
      },
      { idempotencyKey: idem("s7-upgrade") },
    );
    const upInv = obj(up.latest_invoice) ?? {};
    const isProration = (/** @type {any} */ l) =>
      l?.proration === true || l?.parent?.subscription_item_details?.proration === true;
    const upProration = (upInv.lines?.data ?? []).some(isProration);
    const down = await client.post(
      `subscriptions/${sub.id}`,
      {
        items: [{ id: itemId, price: low.id }],
        proration_behavior: "create_prorations",
        "expand[]": "latest_invoice",
      },
      { idempotencyKey: idem("s7-downgrade") },
    );
    const downInv = obj(down.latest_invoice) ?? {};
    const pending = await client.get("invoiceitems", {
      customer: cus.id,
      pending: true,
      limit: 10,
    });
    const credit = (pending.data ?? [])
      .filter((/** @type {any} */ i) => Number(i.amount) < 0)
      .reduce((s, /** @type {any} */ i) => s + Number(i.amount), 0);
    const ended = await client.del(`subscriptions/${sub.id}`);
    const checks = [
      check(
        "subscription started",
        ["active", "trialing"].includes(sub.status),
        `status=${sub.status}`,
      ),
      check(
        "upgrade invoiced at once with a prorated adjustment",
        upInv.id !== undefined &&
          upInv.id !== firstInvoice &&
          upProration &&
          Number(upInv.amount_due) > 0,
        `invoice ${upInv.id ?? "none"} amount_due=${upInv.amount_due ?? "?"}, proration lines=${upProration}`,
      ),
      check(
        "downgrade not invoiced now; credit carried to the next invoice",
        (downInv.id ?? null) === (upInv.id ?? null) && credit < 0,
        `latest invoice unchanged=${(downInv.id ?? null) === (upInv.id ?? null)}, pending credit ${credit}`,
      ),
      check(
        "test subscription cancelled after the run",
        ended.status === "canceled",
        `status=${ended.status}`,
      ),
    ];
    results.push({
      id: "S7",
      title: "Plan upgrade and downgrade (Academorix subscription)",
      proves:
        "Terms s.4 (upgrades now with a disclosed prorated adjustment; downgrades at the next cycle); ADR 0006 decision 8",
      status: verdict(checks),
      objects: {
        customer: cus.id ?? null,
        subscription: sub.id ?? null,
        upgradeInvoice: upInv.id ?? null,
        upgradeAmountDue: upInv.amount_due ?? null,
        downgradeCredit: credit,
        lowPrice: low.id ?? null,
        highPrice: high.id ?? null,
      },
      checks,
      note:
        "Prices are test fixtures (lookup keys t13_test_*); the evidence is the proration behaviour the code " +
        "sends, not the list price. The subscription is cancelled at the end of the run.",
      screenshots: [
        "Platform Dashboard (test) > Billing > Subscriptions > the subscription > history",
        "Platform Dashboard (test) > Billing > Invoices > the upgrade invoice (proration lines)",
      ],
    });
  }

  return {
    issue: "ACA-2560",
    item: "Legal v2.2 T13",
    runId,
    startedAt,
    finishedAt: now().toISOString(),
    mode: "test",
    account,
    plan,
    feeBps: bps,
    currency,
    amountMinor,
    applicationFeeMinor: fee,
    passed: results.every((r) => r.status !== "fail"),
    scenarios: results,
  };
}

/**
 * The Markdown record finance files with the screenshots.
 *
 * @param {Awaited<ReturnType<typeof runSet>>} rec
 */
export function renderMarkdown(rec) {
  const L = [];
  L.push(`# T13 Stripe test-mode transaction set, run ${rec.runId}`);
  L.push("");
  L.push(
    `${rec.issue} (${rec.item}). Stripe TEST mode only. Connected account \`${rec.account}\`, plan ${rec.plan} ` +
      `(${rec.feeBps} bps), ${rec.amountMinor} ${rec.currency.toUpperCase()} minor units per charge ` +
      `(Academorix fee ${rec.applicationFeeMinor}). Started ${rec.startedAt}, finished ${rec.finishedAt}.`,
  );
  L.push("");
  L.push(
    `Overall: **${rec.passed ? "PASS" : "FAIL"}** (a skipped scenario is re-run, never counted as a pass).`,
  );
  L.push("");
  L.push("| Scenario | What it shows | Result |");
  L.push("| --- | --- | --- |");
  for (const s of rec.scenarios)
    L.push(`| ${s.id} ${s.title} | ${s.proves} | ${s.status.toUpperCase()} |`);
  for (const s of rec.scenarios) {
    L.push("");
    L.push(`## ${s.id} ${s.title}: ${s.status.toUpperCase()}`);
    L.push("");
    for (const c of s.checks) L.push(`- [${c.ok ? "x" : " "}] ${c.name}: ${c.detail}`);
    if (s.note) {
      L.push("");
      L.push(`Note: ${s.note}`);
    }
    L.push("");
    L.push("| Object | Value |");
    L.push("| --- | --- |");
    for (const [k, v] of Object.entries(s.objects))
      L.push(`| ${k} | ${v === null ? "-" : `\`${v}\``} |`);
    L.push("");
    L.push("Screenshots to file with this record:");
    L.push("");
    for (const shot of s.screenshots) L.push(`- [ ] ${shot}`);
  }
  L.push("");
  return L.join("\n");
}

/**
 * @param {string[]} argv
 * @returns {Record<string, string | boolean>}
 */
export function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new TestSetError("bad_args", `unexpected argument ${a}`);
    const name = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      out[name] = next;
      i++;
    } else out[name] = true;
  }
  return out;
}

/**
 * The command line. Returns the exit code; prints a summary only (never the key).
 *
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, fetchImpl?: typeof fetch,
 *   write?: (path: string, text: string) => void, print?: (s: string) => void,
 *   now?: () => Date, sleep?: (ms: number) => Promise<void> }} [io]
 */
export async function main(argv, io = {}) {
  const env = io.env ?? process.env;
  const print = io.print ?? ((s) => process.stdout.write(`${s}\n`));
  const write =
    io.write ??
    ((path, text) => {
      mkdirSync(resolve(path, ".."), { recursive: true });
      writeFileSync(path, text);
    });
  const now = io.now ?? (() => new Date());
  try {
    const args = parseArgs(argv);
    if (args.help) {
      print(
        "usage: STRIPE_TEST_SECRET_KEY=... node packages/academorix/cli/src/core/scripts/deploy/stripe-test-set.mjs --account acct_... --out <dir> " +
          "[--plan pro] [--currency aed] [--amount 10000] [--only S1,S2] [--format json]",
      );
      return 0;
    }
    const key = assertTestKey(env.STRIPE_TEST_SECRET_KEY);
    if (typeof args.out !== "string")
      throw new TestSetError("no_out", "--out <folder> is required");
    const amount = args.amount === undefined ? 10_000 : Number(args.amount);
    const only =
      typeof args.only === "string"
        ? args.only.split(",").map((s) => s.trim().toUpperCase())
        : [...SCENARIOS];
    const unknown = only.filter((s) => !SCENARIOS.includes(s));
    if (unknown.length)
      throw new TestSetError("bad_only", `unknown scenario ${unknown.join(", ")}`);
    const runId = now().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").toLowerCase();
    const client = createClient({ key, fetchImpl: io.fetchImpl });
    const rec = await runSet({
      client,
      account: String(args.account ?? ""),
      runId,
      plan: typeof args.plan === "string" ? args.plan : "pro",
      currency: typeof args.currency === "string" ? args.currency.toLowerCase() : "aed",
      amountMinor: amount,
      only,
      now,
      ...(io.sleep ? { sleep: io.sleep } : {}),
    });
    const base = join(args.out, `t13-stripe-test-set-${runId}`);
    write(`${base}.json`, `${JSON.stringify(rec, null, 2)}\n`);
    write(`${base}.md`, renderMarkdown(rec));
    if (args.format === "json") print(JSON.stringify(rec, null, 2));
    else {
      for (const s of rec.scenarios) print(`${s.id} ${s.status.toUpperCase()}  ${s.title}`);
      print(`${rec.passed ? "PASS" : "FAIL"}: record written to ${base}.md and .json`);
    }
    return rec.passed ? 0 : 1;
  } catch (e) {
    if (e instanceof TestSetError) {
      print(`stripe-test-set: ${e.code}: ${e.message}`);
      return 2;
    }
    throw e;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
