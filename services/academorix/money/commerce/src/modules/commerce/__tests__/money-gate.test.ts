import { ERROR_CODE_FIELD } from "@academorix/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { gateKey } from "#lib/module-gate";
import { authAs, endpointsGatedAs, idem, moduleEndpoints, moduleFiles } from "#lib/testing";
import { flagEnvForTest } from "../../../../../../../platform/config/src/modules/flags/services/store.service";
import { moneyGate } from "../functions/gate.function";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * The money pilot gate (owner decision D2, ACA-2011; ACA-2235): with the `payments` module off for
 * an academy every orders, refunds and returns endpoint refuses with `money_module_off` before it
 * reads or writes anything, for every role. The desk's own orders stay reachable for a cashier
 * while `frontDesk.mobilePayments` is on. What the pilot uses (invoices, Record payment, pay-as-
 * you-go rates, the front desk's internal desk orders) answers with the module off. With the
 * module on, every gated endpoint answers as before.
 */

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

async function setFlag(tenantId: string, key: string, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key,
      value,
      reason: "money gate test",
    },
    { authData: operator },
  );
  moneyGate.reset();
}

const as = (authData: AuthData) => ({ authData });

/** The stable code of a refusal, or `ok`, or the transport code of any other error. */
async function outcome(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    const fields = (e as { details?: { fields?: { field: string; message: string }[] } }).details
      ?.fields;
    return (
      fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message ??
      (e as { code?: string }).code ??
      String(e)
    );
  }
}

const OFF = "money_module_off";

/** Every gated exposed endpoint, called with a well-formed (or at least well-typed) request. */
function gated(w: World): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  const id = "ord_00000000000000000000000000";
  return {
    quoteOrder: (a) =>
      commerce.quoteOrder({ payerUserId: w.family.userID, lines: [] } as never, as(a)),
    createOrderEndpoint: (a) =>
      commerce.createOrderEndpoint(
        { idempotencyKey: k(), payerUserId: w.family.userID, lines: [], submit: false } as never,
        as(a),
      ),
    adminOrders: (a) => commerce.adminOrders({}, as(a)),
    adminOrder: (a) => commerce.adminOrder({ id }, as(a)),
    transitionOrders: (a) =>
      commerce.transitionOrders({ idempotencyKey: k(), orderIds: [id], to: "cancelled" }, as(a)),
    adminRefunds: (a) => commerce.adminRefunds({}, as(a)),
    issueRefund: (a) =>
      commerce.issueRefund(
        {
          idempotencyKey: k(),
          orderId: id,
          amountMinor: 100,
          destination: "wallet",
          reason: "gate",
          note: "gate",
        } as never,
        as(a),
      ),
    refundRouteAsPaidEndpoint: (a) => commerce.refundRouteAsPaidEndpoint({ orderId: id }, as(a)),
    refundAsPaid: (a) =>
      commerce.refundAsPaid(
        { idempotencyKey: k(), orderId: id, amountMinor: 100, reason: "gate", note: "gate" },
        as(a),
      ),
    decideRefunds: (a) =>
      commerce.decideRefunds({ idempotencyKey: k(), refundIds: [id], approve: true }, as(a)),
    markRefundPaidOutEndpoint: (a) =>
      commerce.markRefundPaidOutEndpoint({ idempotencyKey: k(), id, reference: "REF-1" }, as(a)),
    adminReturns: (a) => commerce.adminReturns({}, as(a)),
    advanceReturns: (a) =>
      commerce.advanceReturns({ idempotencyKey: k(), returnIds: [id], to: "received" }, as(a)),
    myOrders: (a) => commerce.myOrders({}, as(a)),
    order: (a) => commerce.order({ id }, as(a)),
    requestRefund: (a) =>
      commerce.requestRefund(
        {
          idempotencyKey: k(),
          orderId: id,
          amountMinor: 100,
          destination: "wallet",
          reason: "gate",
          note: "gate",
        },
        as(a),
      ),
    requestReturn: (a) =>
      commerce.requestReturn(
        {
          idempotencyKey: k(),
          orderId: id,
          lineId: id,
          quantity: 1,
          reason: "gate",
          resolution: "refund",
          note: "gate",
        },
        as(a),
      ),
  };
}

/** The two order reads the Desk tab takes payments on: open to a cashier while mobile payments is on. */
const DESK_ORDERS = ["adminOrders", "adminOrder"];

/** Exposed endpoints of the service whose path is about orders, refunds or returns. */
function declaredGatedEndpoints(): { name: string; body: string }[] {
  const out: { name: string; body: string }[] = [];
  for (const f of ["../actions/api-admin.action.ts", "../actions/api-family.action.ts"]) {
    const src = readFileSync(join(__dirname, f), "utf8");
    const parts = src.split(/\nexport const (\w+) = api/).slice(1);
    for (let i = 0; i < parts.length; i += 2) {
      const head = parts[i + 1]!.slice(0, 260);
      const exposed = /expose:\s*true/.test(head);
      const path = /path:\s*"([^"]+)"/.exec(head)?.[1] ?? "";
      if (exposed && /^\/commerce\/(admin\/)?(orders|refunds|returns)\b/.test(path))
        out.push({ name: parts[i]!, body: parts[i + 1]! });
    }
  }
  return out.sort((x, y) => x.name.localeCompare(y.name));
}

describe("payments gate: the module is off", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("paygate");
    // A membership gives the world's athlete a billing scope, so a desk invoice can be issued.
    const plan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Gate squad",
        cadence: "monthly",
        priceMinor: 45_000,
        currency: "AED",
        teamId: null,
        description: "Gate squad",
        active: true,
      },
      as(w.owner),
    );
    await commerce.startMembership(
      {
        athleteId: w.athleteId,
        payerUserId: w.family.userID,
        scopeId: w.dubai.id,
        planId: plan.id,
        planName: "Gate squad",
        priceMinor: 45_000,
        cadence: "monthly",
        startsOn: new Date().toISOString().slice(0, 10),
        sourceKey: `gate-${idem()}`,
      },
      as(w.owner),
    );
    await setFlag(w.tenantId, "payments", false);
  });

  afterAll(async () => {
    await setFlag(w.tenantId, "payments", null);
  });

  it("every orders, refunds and returns endpoint is in this test (a new one must be added here)", () => {
    expect(declaredGatedEndpoints().map((e) => e.name)).toEqual(Object.keys(gated(w)).sort());
  });

  it("every exposed endpoint of the module's paths is gated, minus the open-on-purpose list", () => {
    // paymentsCaller / deskOrdersCaller (the map's `calls`); financeOps' endpoints are its own
    expect(endpointsGatedAs(moduleFiles("payments"), "payments")).toEqual(
      moduleEndpoints("payments"),
    );
  });

  it("every one of them starts at the gate, before any other work", () => {
    for (const { name, body } of declaredGatedEndpoints()) {
      const handler = body.slice(body.indexOf("=>"));
      const first = handler.search(/\bme\(\)|paymentsCaller\(\)|deskOrdersCaller\(\)/);
      const want = DESK_ORDERS.includes(name) ? "deskOrdersCaller()" : "paymentsCaller()";
      expect({ name, first: handler.slice(first, first + want.length) }).toEqual({
        name,
        first: want,
      });
    }
  });

  it("refuses every one with money_module_off, for every role", async () => {
    // The desk's two order reads are checked on their own below (a cashier's permission opens them).
    const calls = Object.entries(gated(w)).filter(([n]) => !DESK_ORDERS.includes(n));
    for (const who of [w.owner, w.admin, w.finance, w.frontDesk, w.family]) {
      for (const [name, call] of calls) {
        expect({ name, c: await outcome(call(who)) }).toEqual({ name, c: OFF });
      }
    }
    for (const [name, call] of Object.entries(gated(w)).filter(([n]) => DESK_ORDERS.includes(n)))
      expect({ name, c: await outcome(call(w.family)) }).toEqual({ name, c: OFF });
  });

  it("names the reason in words a person can act on", async () => {
    await expect(commerce.adminRefunds({}, as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/aren't switched on/),
    });
  });

  it("the desk's order reads answer a cashier while frontDesk.mobilePayments is on, and refuse it when off", async () => {
    const calls = gated(w);
    for (const name of DESK_ORDERS)
      expect({ name, c: await outcome(calls[name]!(w.frontDesk)) }).not.toEqual({ name, c: OFF });
    expect(await outcome(commerce.adminOrders({}, as(w.frontDesk)))).toBe("ok");
    // Not just the module: the academy's mobile-payments switch decides.
    await setFlag(w.tenantId, "frontDesk.mobilePayments", false);
    for (const name of DESK_ORDERS)
      expect({ name, c: await outcome(calls[name]!(w.frontDesk)) }).toEqual({ name, c: OFF });
    await setFlag(w.tenantId, "frontDesk.mobilePayments", null);
  });

  it("a caller without the cashier permission gets no desk exemption", async () => {
    expect(await outcome(commerce.adminOrders({}, as(w.family)))).toBe(OFF);
    expect(await outcome(commerce.adminOrder({ id: "ord_x" }, as(w.family)))).toBe(OFF);
  });

  it("the pilot's own money paths still answer", async () => {
    const due = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    // Invoices: issue one, then Record payment on it.
    const inv = await commerce.issueOneOffInvoice(
      {
        idempotencyKey: idem(),
        athleteId: w.athleteId,
        description: "Kit",
        amountMinor: 5_000,
        dueOn: due,
      },
      as(w.finance),
    );
    expect(await outcome(commerce.adminInvoices({}, as(w.finance)))).toBe("ok");
    const paid = await commerce.recordInvoicePayment(
      {
        id: inv.id,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: inv.total.amountMinor,
        reference: "R-1",
      },
      as(w.finance),
    );
    expect(paid.status).toBe("paid");
    // Pay-as-you-go rates.
    const rate = await commerce.createPaygRate(
      { idempotencyKey: idem(), name: "Gate drop-in" },
      as(w.owner),
    );
    expect(rate.name).toBe("Gate drop-in");
    expect(await outcome(commerce.listPricingOffers(as(w.owner)))).toBe("ok");
    // Fee plans and memberships.
    expect(await outcome(commerce.membershipPlans(as(w.owner)))).toBe("ok");
  });

  it("caches one answer per tenant, user and flag", () => {
    expect(gateKey(w.tenantId, w.owner.userID, "payments")).not.toBe(
      gateKey(w.tenantId, w.family.userID, "payments"),
    );
    expect(gateKey(w.tenantId, w.owner.userID, "payments")).not.toBe(
      gateKey(w.tenantId, w.owner.userID, "expenses"),
    );
  });
});

describe("payments gate: the module is on", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("payon");
    await setFlag(w.tenantId, "payments", true);
  });

  afterAll(async () => {
    await setFlag(w.tenantId, "payments", null);
  });

  it("no gated endpoint is refused by the gate", async () => {
    for (const who of [w.owner, w.frontDesk, w.family]) {
      for (const [name, call] of Object.entries(gated(w))) {
        expect({ name, c: await outcome(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the lists answer", async () => {
    expect(await outcome(commerce.adminOrders({}, as(w.owner)))).toBe("ok");
    expect(await outcome(commerce.adminRefunds({}, as(w.owner)))).toBe("ok");
    expect(await outcome(commerce.adminReturns({}, as(w.owner)))).toBe("ok");
    expect(await outcome(commerce.myOrders({}, as(w.family)))).toBe("ok");
  });
});

/*
 * The owner's "all on now" (28 Nov 2026, FIG-88): `payments` is on in production by default and as
 * a global override (config migration 3), so the money gate opens for an academy with no override.
 */
describe("payments gate: production after the owner's all-on decision", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("payallon");
    await setFlag(w.tenantId, "payments", null);
    flagEnvForTest("production");
    moneyGate.reset();
  });

  afterAll(() => {
    flagEnvForTest(null);
    moneyGate.reset();
  });

  it("no gated endpoint is refused by the gate, and the lists answer", async () => {
    for (const who of [w.owner, w.frontDesk, w.family]) {
      for (const [name, call] of Object.entries(gated(w))) {
        expect({ name, c: await outcome(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
    expect(await outcome(commerce.adminOrders({}, as(w.owner)))).toBe("ok");
  });

  it("an academy override still switches it off", async () => {
    await setFlag(w.tenantId, "payments", false);
    // adminRefunds, not adminOrders: the orders list lets a desk holder through while
    // frontDesk.mobilePayments is on (requirePaymentsOrDesk), and the owner holds the desk
    expect(await outcome(commerce.adminRefunds({}, as(w.owner)))).toBe(OFF);
    await setFlag(w.tenantId, "payments", null);
  });
});
