/**
 * Tests for the T13 Stripe test-mode transaction set (ACA-2560): the key and live-mode guards, the
 * request shapes (they must match what the code sends), each scenario's checks against a scripted
 * fake Stripe, and the record. No network: every call goes to `fakeStripe`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  PLAN_FEE_BPS,
  SCENARIOS,
  TestSetError,
  anyLive,
  applicationFee,
  assertTestKey,
  createClient,
  form,
  keyMode,
  main,
  parseArgs,
  proportionalFeeRefund,
  renderMarkdown,
  runSet,
} from "../../src/core/scripts/deploy/stripe-test-set.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
/**
 * Builds a fake Stripe key at runtime, so no source line is key-shaped for the secret scan
 * (the train's gitleaks history scan fails on any matching line, even a fake one).
 *
 * @param {string} kind `sk`, `rk` or `pk`.
 * @param {string} mode `test` or `live`.
 * @param {string} tail The fake value after the prefix.
 * @returns {string} The joined key.
 */
const fakeKey = (kind, mode, tail) => [kind, mode, tail].join("_");
const KEY = fakeKey("sk", "test", "fakeT13");
/** A fake LIVE secret key: the tool must refuse it before any request. */
const LIVE_KEY = fakeKey("sk", "live", "abc123");
const ACCT = "acct_1T13academy";

/**
 * A scripted Stripe: answers by method + path, keeps every request. `tweak` changes the answers
 * for the failure cases.
 *
 * @param {{ tweak?: Record<string, unknown> }} [o]
 */
function fakeStripe(o = {}) {
  const t = /** @type {Record<string, any>} */ (o.tweak ?? {});
  /** @type {Array<{ method: string, url: URL, headers: Record<string, string>, body: URLSearchParams | null }>} */
  const calls = [];
  let n = 0;
  /** @type {Record<string, any>} */
  const charges = {};
  /** @type {Record<string, any>} */
  const fees = {};
  const pending = [];
  let subPrice = null;
  let latestInvoice = "in_first";
  /** @param {number} status @param {unknown} json */
  const reply = (status, json) =>
    /** @type {Response} */ (
      /** @type {unknown} */ ({ ok: status < 400, status, json: async () => json })
    );
  /** @type {typeof fetch} */
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = String(init.method ?? "GET");
    const headers = /** @type {Record<string, string>} */ (init.headers ?? {});
    const body = init.body ? new URLSearchParams(String(init.body)) : null;
    calls.push({ method, url, headers, body });
    const path = url.pathname.replace(/^\/v1\//, "");
    const id = (/** @type {string} */ p) => `${p}_${++n}`;
    if (method === "GET" && path === `accounts/${ACCT}`)
      return reply(200, {
        id: ACCT,
        livemode: t.accountLive ?? false,
        charges_enabled: true,
        controller: t.controller ?? {
          fees: { payer: "account" },
          losses: { payments: "stripe" },
          requirement_collection: "stripe",
          stripe_dashboard: { type: "full" },
        },
        settings: { payouts: { schedule: { interval: t.payoutInterval ?? "manual" } } },
      });
    if (method === "POST" && path === "payment_intents") {
      const pm = body?.get("payment_method");
      if (pm === "pm_sca_attached" && body?.get("off_session") === "true")
        return reply(402, {
          error: {
            type: "card_error",
            code: "authentication_required",
            payment_intent: { id: "pi_sca", status: "requires_payment_method" },
          },
        });
      const amount = Number(body?.get("amount"));
      const appFee = Number(body?.get("application_fee_amount") ?? 0);
      const ch = id("ch");
      const fee = id("fee");
      charges[ch] = { pm, amount };
      fees[fee] = { id: fee, amount: appFee, amount_refunded: 0, livemode: false };
      return reply(200, {
        id: id("pi"),
        object: "payment_intent",
        livemode: false,
        status: "succeeded",
        transfer_data: null,
        on_behalf_of: null,
        latest_charge: {
          id: ch,
          application_fee: fee,
          application_fee_amount: t.wrongFee ?? appFee,
          calculated_statement_descriptor: "TEST ACADEMY",
          balance_transaction: {
            fee_details: [
              { type: "stripe_fee", amount: 390 },
              { type: "application_fee", amount: appFee },
            ],
          },
        },
      });
    }
    if (method === "POST" && path === "refunds") {
      const amount = Number(body?.get("amount"));
      const feeIds = Object.keys(fees);
      const last = fees[feeIds[feeIds.length - 1]];
      const full = amount >= 10_000;
      last.amount_refunded = full ? last.amount : Math.floor((last.amount * amount) / 10_000);
      return reply(200, {
        id: id("re"),
        livemode: false,
        status: "succeeded",
        balance_transaction: { fee: t.refundFee ?? 0, currency: "aed" },
      });
    }
    if (method === "GET" && path.startsWith("application_fees/"))
      return reply(200, fees[path.split("/")[1]]);
    if (method === "GET" && path === "disputes")
      return reply(200, {
        object: "list",
        data: t.noDispute
          ? []
          : [
              {
                id: "dp_1",
                livemode: false,
                status: "needs_response",
                reason: "fraudulent",
                balance_transactions: [{ amount: -10_000, fee: 6_000 }],
              },
            ],
      });
    if (method === "GET" && path === "balance")
      return reply(200, { livemode: false, available: [{ currency: "aed", amount: 25_000 }] });
    if (method === "POST" && path === "payouts")
      return reply(200, {
        id: "po_1",
        livemode: false,
        amount: Number(body?.get("amount")),
        currency: "aed",
        status: "pending",
      });
    if (method === "GET" && path === "payouts")
      return reply(200, {
        object: "list",
        data: t.noPayouts ? [] : [{ id: "po_old", amount: 900, currency: "aed", status: "paid" }],
      });
    if (method === "POST" && path === "customers")
      return reply(200, { id: id("cus"), livemode: false });
    if (method === "POST" && path === "setup_intents")
      return reply(200, {
        id: id("seti"),
        livemode: false,
        status: "succeeded",
        usage: body?.get("usage"),
        payment_method: "pm_saved_visa",
      });
    if (method === "POST" && path.startsWith("payment_methods/"))
      return reply(200, { id: "pm_sca_attached", livemode: false });
    if (method === "GET" && path === "prices") return reply(200, { object: "list", data: [] });
    if (method === "POST" && path === "prices")
      return reply(200, { id: `price_${body?.get("lookup_key")}`, livemode: false });
    if (method === "POST" && path === "subscriptions") {
      subPrice = body?.get("items[0][price]");
      return reply(200, {
        id: "sub_1",
        livemode: false,
        status: "active",
        latest_invoice: latestInvoice,
        items: { data: [{ id: "si_1", price: { id: subPrice } }] },
      });
    }
    if (method === "POST" && path === "subscriptions/sub_1") {
      const behaviour = body?.get("proration_behavior");
      if (behaviour === "always_invoice") latestInvoice = "in_upgrade";
      else pending.push({ id: "ii_credit", amount: -15_000 });
      return reply(200, {
        id: "sub_1",
        livemode: false,
        status: "active",
        latest_invoice: {
          id: latestInvoice,
          amount_due: latestInvoice === "in_upgrade" ? 15_000 : 0,
          lines: { data: [{ proration: latestInvoice === "in_upgrade" }] },
        },
      });
    }
    if (method === "GET" && path === "invoiceitems")
      return reply(200, { object: "list", data: pending });
    if (method === "DELETE" && path === "subscriptions/sub_1")
      return reply(200, { id: "sub_1", livemode: false, status: "canceled" });
    return reply(404, { error: { type: "invalid_request_error", code: "resource_missing" } });
  };
  return { fetchImpl, calls };
}

/** @param {ReturnType<typeof fakeStripe>} f @param {Partial<Parameters<typeof runSet>[0]>} [o] */
const run = (f, o = {}) =>
  runSet({
    client: createClient({ key: KEY, fetchImpl: f.fetchImpl }),
    account: ACCT,
    runId: "20261130t120000",
    sleep: async () => {},
    disputePolls: 2,
    now: () => new Date("2026-11-30T12:00:00Z"),
    ...o,
  });

describe("keys and modes", () => {
  it("knows test and live keys by prefix only", () => {
    assert.equal(keyMode(fakeKey("sk", "test", "abc123")), "test");
    assert.equal(keyMode(fakeKey("rk", "test", "abc123")), "test");
    assert.equal(keyMode(LIVE_KEY), "live");
    assert.equal(keyMode(fakeKey("rk", "live", "abc123")), "live");
    assert.equal(keyMode(fakeKey("pk", "test", "abc123")), null);
    assert.equal(keyMode(undefined), null);
  });

  it("refuses a live key and a missing key before any request", () => {
    assert.throws(() => assertTestKey(LIVE_KEY), { code: "live_key_refused" });
    assert.throws(() => assertTestKey(""), { code: "no_test_key" });
    assert.throws(
      () =>
        createClient({
          key: LIVE_KEY,
          fetchImpl: async () => {
            throw new Error("called");
          },
        }),
      {
        code: "live_key_refused",
      },
    );
  });

  it("stops on any live-mode answer, a listed object included", async () => {
    assert.equal(anyLive({ livemode: true }), true);
    assert.equal(
      anyLive({ object: "list", data: [{ livemode: false }, { livemode: true }] }),
      true,
    );
    assert.equal(anyLive({ livemode: false, data: [] }), false);
    const f = fakeStripe({ tweak: { accountLive: true } });
    await assert.rejects(run(f), { code: "live_answer" });
  });

  it("never puts the key in an error, the record or the request log", async () => {
    const f = fakeStripe();
    const client = createClient({ key: KEY, fetchImpl: f.fetchImpl });
    const err = await client.get("nothing/here").catch((e) => e);
    assert.ok(err instanceof TestSetError);
    assert.ok(!String(err.message).includes(KEY));
    const rec = await runSet({
      client,
      account: ACCT,
      runId: "r1",
      sleep: async () => {},
      now: () => new Date("2026-11-30T12:00:00Z"),
    });
    assert.ok(!JSON.stringify(rec).includes(KEY));
    assert.ok(!renderMarkdown(rec).includes(KEY));
    assert.ok(!JSON.stringify(client.log).includes(KEY));
  });
});

describe("money rules", () => {
  it("the plan fees match ACADEMY_PLANS in the domain", () => {
    const src = readFileSync(
      join(root, "packages/academorix/domain/src/core/billing/academy-plans.ts"),
      "utf8",
    );
    for (const [plan, bps] of Object.entries(PLAN_FEE_BPS)) {
      const block = new RegExp(`\\n  ${plan}: \\{[\\s\\S]*?payFeeBps: (\\d+),`).exec(src);
      assert.ok(block, `plan ${plan} in academy-plans.ts`);
      assert.equal(Number(block[1]), bps, `${plan} payFeeBps`);
    }
  });

  it("rounds the application fee half up, never above the amount", () => {
    assert.equal(applicationFee(10_000, 100), 100);
    assert.equal(applicationFee(150, 150), 2); // 2.25 -> 2
    assert.equal(applicationFee(100, 150), 2); // 1.5 -> 2 (half up)
    assert.equal(applicationFee(1, 10_000), 1);
    assert.throws(() => applicationFee(1.5, 100), { code: "bad_amount" });
  });

  it("gives back a proportional fee on a partial refund, rounded down", () => {
    assert.equal(proportionalFeeRefund(150, 10_000, 5_000), 75);
    assert.equal(proportionalFeeRefund(101, 10_000, 5_000), 50);
    assert.equal(proportionalFeeRefund(0, 10_000, 5_000), 0);
  });

  it("encodes nested params the way Stripe reads them", () => {
    const q = new URLSearchParams(
      form({ a: 1, m: { t13_run: "r" }, items: [{ id: "si", price: "p" }], x: undefined }),
    );
    assert.equal(q.get("a"), "1");
    assert.equal(q.get("m[t13_run]"), "r");
    assert.equal(q.get("items[0][id]"), "si");
    assert.equal(q.get("items[0][price]"), "p");
    assert.equal(q.has("x"), false);
  });
});

describe("the set against a scripted Stripe", () => {
  it("passes every scenario when Stripe behaves as ADR 0006 says", async () => {
    const rec = await run(fakeStripe());
    assert.deepEqual(
      rec.scenarios.map((s) => [s.id, s.status]),
      SCENARIOS.map((id) => [id, "pass"]),
    );
    assert.equal(rec.passed, true);
    assert.equal(rec.mode, "test");
    assert.equal(rec.applicationFeeMinor, 100);
  });

  it("sends the production request shapes", async () => {
    const f = fakeStripe();
    await run(f);
    const connected = f.calls.filter((c) =>
      /^\/v1\/(payment_intents|refunds|disputes|balance|payouts|setup_intents|payment_methods)/.test(
        c.url.pathname,
      ),
    );
    assert.ok(connected.length > 0);
    for (const c of connected) assert.equal(c.headers["stripe-account"], ACCT, c.url.pathname);
    // Platform objects never carry Stripe-Account: the collected fee and Academorix's own billing.
    for (const c of f.calls.filter((x) =>
      /^\/v1\/(application_fees|prices|subscriptions|invoiceitems)/.test(x.url.pathname),
    ))
      assert.equal(c.headers["stripe-account"], undefined, c.url.pathname);
    for (const c of f.calls) {
      assert.equal(c.headers.authorization, `Bearer ${KEY}`);
      if (c.method === "POST") assert.match(c.headers["idempotency-key"], /^t13-20261130t120000-/);
    }
    const pis = f.calls.filter(
      (c) => c.method === "POST" && c.url.pathname === "/v1/payment_intents",
    );
    for (const c of pis) {
      assert.equal(c.body?.get("application_fee_amount"), "100");
      assert.equal(c.body?.get("confirm"), "true");
      assert.equal(c.body?.has("transfer_data[destination]"), false);
      assert.equal(c.body?.get("metadata[t13_run]"), "20261130t120000");
    }
    const refunds = f.calls.filter((c) => c.url.pathname === "/v1/refunds");
    assert.equal(refunds.length, 2);
    for (const c of refunds) assert.equal(c.body?.get("refund_application_fee"), "true");
    const si = f.calls.find((c) => c.url.pathname === "/v1/setup_intents");
    assert.equal(si?.body?.get("usage"), "off_session");
    const offSession = pis.filter((c) => c.body?.get("off_session") === "true");
    assert.equal(offSession.length, 2);
    const changes = f.calls.filter(
      (c) => c.url.pathname === "/v1/subscriptions/sub_1" && c.method === "POST",
    );
    assert.deepEqual(
      changes.map((c) => c.body?.get("proration_behavior")),
      ["always_invoice", "create_prorations"],
    );
  });

  it("uses the fee of the chosen plan", async () => {
    const f = fakeStripe();
    const rec = await run(f, { plan: "starter", only: ["S1"] });
    assert.equal(rec.applicationFeeMinor, 150);
    const pi = f.calls.find((c) => c.url.pathname === "/v1/payment_intents");
    assert.equal(pi?.body?.get("application_fee_amount"), "150");
  });

  it("fails S1 when the account is not set up as ADR 0006 says", async () => {
    const rec = await run(
      fakeStripe({
        tweak: {
          controller: {
            fees: { payer: "application" },
            losses: { payments: "application" },
            requirement_collection: "stripe",
            stripe_dashboard: { type: "express" },
          },
        },
      }),
      { only: ["S1"] },
    );
    const s1 = rec.scenarios[0];
    assert.equal(s1.status, "fail");
    assert.equal(rec.passed, false);
    const failed = s1.checks.filter((c) => !c.ok).map((c) => c.name);
    assert.deepEqual(failed, [
      "fees payer is the academy",
      "Stripe carries losses",
      "full Dashboard",
    ]);
  });

  it("fails S1 when Stripe recorded another application fee", async () => {
    const rec = await run(fakeStripe({ tweak: { wrongFee: 99 } }), { only: ["S1"] });
    assert.equal(rec.scenarios[0].status, "fail");
  });

  it("fails S2 when a refund gives Stripe's processing fee back", async () => {
    const rec = await run(fakeStripe({ tweak: { refundFee: -390 } }), { only: ["S2"] });
    const s2 = rec.scenarios[0];
    assert.equal(s2.status, "fail");
    assert.equal(s2.checks.find((c) => !c.ok)?.name, "Stripe's processing fee is not returned");
    assert.match(String(s2.note), /L09/);
  });

  it("fails S4 when no dispute opens", async () => {
    const rec = await run(fakeStripe({ tweak: { noDispute: true } }), { only: ["S4"] });
    assert.equal(rec.scenarios[0].status, "fail");
  });

  it("records the newest payout on an automatic schedule, and skips (never passes) with none", async () => {
    const auto = await run(fakeStripe({ tweak: { payoutInterval: "daily" } }), { only: ["S5"] });
    assert.equal(auto.scenarios[0].status, "pass");
    assert.equal(auto.scenarios[0].objects.payout, "po_old");
    const none = await run(fakeStripe({ tweak: { payoutInterval: "daily", noPayouts: true } }), {
      only: ["S5"],
    });
    assert.equal(none.scenarios[0].status, "skipped");
    assert.equal(none.scenarios[0].checks.length, 0);
    assert.match(String(none.scenarios[0].note), /--only S5/);
  });

  it("refuses a bad account, plan or currency", async () => {
    await assert.rejects(run(fakeStripe(), { account: "cus_1" }), { code: "bad_account" });
    await assert.rejects(run(fakeStripe(), { plan: "gold" }), { code: "bad_plan" });
    await assert.rejects(run(fakeStripe(), { currency: "AED1" }), { code: "bad_currency" });
  });
});

describe("the record and the command line", () => {
  it("renders every scenario with its checks, objects and screenshot list", async () => {
    const md = renderMarkdown(await run(fakeStripe()));
    for (const id of SCENARIOS) assert.match(md, new RegExp(`## ${id} .*: PASS`));
    assert.match(md, /Overall: \*\*PASS\*\*/);
    assert.match(md, /Screenshots to file with this record/);
    assert.doesNotMatch(md, /@|\b4242\b/);
  });

  it("parses flags", () => {
    assert.deepEqual(parseArgs(["--account", "acct_1", "--help"]), {
      account: "acct_1",
      help: true,
    });
    assert.throws(() => parseArgs(["acct_1"]), { code: "bad_args" });
  });

  it("refuses to run without a test key, and writes the record with one", async () => {
    /** @type {string[]} */
    const out = [];
    /** @type {Record<string, string>} */
    const files = {};
    const io = {
      print: (/** @type {string} */ s) => out.push(s),
      write: (/** @type {string} */ p, /** @type {string} */ t) => {
        files[p] = t;
      },
      now: () => new Date("2026-11-30T12:00:00Z"),
      sleep: async () => {},
    };
    const live = await main(["--account", ACCT, "--out", "rec"], {
      ...io,
      env: { STRIPE_TEST_SECRET_KEY: LIVE_KEY },
      fetchImpl: async () => {
        throw new Error("no request may be sent");
      },
    });
    assert.equal(live, 2);
    assert.match(out.join("\n"), /live_key_refused/);
    assert.equal(out.join("\n").includes(LIVE_KEY), false);

    out.length = 0;
    const f = fakeStripe();
    const ok = await main(["--account", ACCT, "--out", "rec", "--only", "s1,s2"], {
      ...io,
      env: { STRIPE_TEST_SECRET_KEY: KEY },
      fetchImpl: f.fetchImpl,
    });
    assert.equal(ok, 0);
    assert.deepEqual(Object.keys(files).sort(), [
      "rec/t13-stripe-test-set-20261130t120000.json",
      "rec/t13-stripe-test-set-20261130t120000.md",
    ]);
    const rec = JSON.parse(files["rec/t13-stripe-test-set-20261130t120000.json"]);
    assert.deepEqual(
      rec.scenarios.map((/** @type {{ id: string }} */ s) => s.id),
      ["S1", "S2"],
    );
    assert.ok(!Object.values(files).join("").includes(KEY));
    assert.ok(!out.join("\n").includes(KEY));

    out.length = 0;
    const bad = await main(["--account", ACCT, "--out", "rec", "--only", "S9"], {
      ...io,
      env: { STRIPE_TEST_SECRET_KEY: KEY },
      fetchImpl: f.fetchImpl,
    });
    assert.equal(bad, 2);
    assert.match(out.join("\n"), /bad_only/);
  });
});
