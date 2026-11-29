import { beforeAll, describe, expect, it } from "vitest";
import { commerce, config } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * F-03 follow-up: a return marked "refunded" and a case outcome "refund" create a refund at once, so
 * they are checked at the order's own scope. A returns / cases manager granted one branch cannot
 * refund another branch's order (not_found, nothing changes); the same user still works on their own
 * branch, and a caller granted the whole academy works on any. Needs the Encore test environment.
 */

let W: World;
let dubaiDesk: ReturnType<typeof authAs>;
let dubaiFinance: ReturnType<typeof authAs>;
let kitAed: string;
let kitSar: string;

async function paidOrder(scopeId: string, productId: string) {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId,
      lines: [{ productId, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
  await commerce.recordDeskPayment(
    { idempotencyKey: idem(), id: o.id, method: "cash", reference: `C-${scopeId.slice(-6)}` },
    { authData: W.frontDesk },
  );
  await commerce.transitionOrders(
    { idempotencyKey: idem(), orderIds: [o.id], to: "fulfilled" },
    { authData: W.frontDesk },
  );
  return o;
}

/** A return that waits at "received", the step before "refunded". */
async function receivedReturn(o: Awaited<ReturnType<typeof paidOrder>>) {
  const r = await commerce.requestReturn(
    {
      idempotencyKey: idem(),
      orderId: o.id,
      lineId: o.lines[0]!.id,
      quantity: 1,
      reason: "wrong_size",
      resolution: "refund",
      note: "Too small",
    },
    { authData: W.family },
  );
  for (const to of ["approved", "received"])
    await commerce.advanceReturns(
      { idempotencyKey: idem(), returnIds: [r.id], to },
      { authData: W.admin },
    );
  return r.id;
}

const returnStatus = async (id: string) =>
  (await commerce.adminReturns({}, { authData: W.owner })).returns.find((r) => r.id === id)?.status;

const refundedOn = async (orderId: string) =>
  (await commerce.adminOrder({ id: orderId }, { authData: W.owner })).refunded.amountMinor;

beforeAll(async () => {
  W = await makeWorld("ordscope");
  // Orders, returns and refunds are a module of their own (ACA-2235): switch it on for this academy.
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: W.tenantId,
      key: "payments",
      value: true,
      reason: "order scope test",
    },
    { authData: { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const } },
  );
  dubaiDesk = authAs({
    tenantID: W.tenantId,
    grants: [grant("front_desk", W.dubai.path)],
    name: "Dubai Desk",
  });
  dubaiFinance = authAs({
    tenantID: W.tenantId,
    grants: [grant("finance", W.dubai.path)],
    name: "Dubai Finance",
  });
  const product = async (currency: string) =>
    (
      await commerce.upsertProduct(
        {
          idempotencyKey: idem(),
          kind: "kit",
          name: `Home kit ${currency}`,
          description: "Shirt + shorts",
          priceMinor: 18_000,
          currency,
          returnWindowDays: 30,
          variants: [],
          sessions: null,
          active: true,
        },
        { authData: W.owner },
      )
    ).id;
  // Each branch bills in its own currency (Dubai AED, Riyadh SAR).
  kitAed = await product("AED");
  kitSar = await product("SAR");
});

describe("a return marked refunded is checked at the order's scope", () => {
  it("a returns manager granted Dubai cannot refund a Riyadh return: not found, nothing changes", async () => {
    const o = await paidOrder(W.riyadh.id, kitSar);
    const id = await receivedReturn(o);
    const r = await commerce.advanceReturns(
      { idempotencyKey: idem(), returnIds: [id], to: "refunded" },
      { authData: dubaiDesk },
    );
    expect(r.ok).toEqual([]);
    expect(r.failed[0]?.message).toMatch(/not found/);
    expect(await returnStatus(id)).toBe("received");
    expect(await refundedOn(o.id)).toBe(0);
  });

  it("a tenant-wide guardian grant beside Dubai desk work widens nothing", async () => {
    const dualDesk = authAs({
      tenantID: W.tenantId,
      grants: [grant("front_desk", W.dubai.path), grant("parent_guardian", W.rootPath)],
      name: "Dubai Desk and guardian",
    });
    const o = await paidOrder(W.riyadh.id, kitSar);
    const id = await receivedReturn(o);
    const r = await commerce.advanceReturns(
      { idempotencyKey: idem(), returnIds: [id], to: "refunded" },
      { authData: dualDesk },
    );
    expect(r.ok).toEqual([]);
    expect(r.failed[0]?.message).toMatch(/not found/);
    expect(await returnStatus(id)).toBe("received");
    expect(await refundedOn(o.id)).toBe(0);
  });

  it("the same user refunds a Dubai return, and the whole academy's admin a Riyadh one", async () => {
    const dubai = await paidOrder(W.dubai.id, kitAed);
    const dubaiReturn = await receivedReturn(dubai);
    const own = await commerce.advanceReturns(
      { idempotencyKey: idem(), returnIds: [dubaiReturn], to: "refunded" },
      { authData: dubaiDesk },
    );
    expect(own.failed).toEqual([]);
    expect(await returnStatus(dubaiReturn)).toBe("refunded");

    const riyadh = await paidOrder(W.riyadh.id, kitSar);
    const riyadhReturn = await receivedReturn(riyadh);
    const any = await commerce.advanceReturns(
      { idempotencyKey: idem(), returnIds: [riyadhReturn], to: "refunded" },
      { authData: W.admin },
    );
    expect(any.failed).toEqual([]);
    expect(await returnStatus(riyadhReturn)).toBe("refunded");
  });
});

describe("a case outcome 'refund' is checked at the order's scope", () => {
  async function caseOn(orderId: string) {
    const c = await commerce.openCase(
      {
        idempotencyKey: idem(),
        category: "billing",
        subject: "Wrong kit size",
        description: "The kit we bought does not fit and we want our money back.",
        orderId,
      },
      { authData: W.family },
    );
    await commerce.updateCase(
      { idempotencyKey: idem(), id: c.id, status: "in_progress", assigneeUserId: W.admin.userID },
      { authData: W.admin },
    );
    return c.id;
  }
  const resolveWithRefund = (id: string, currency: string, who: ReturnType<typeof authAs>) =>
    commerce.updateCase(
      {
        idempotencyKey: idem(),
        id,
        status: "resolved",
        outcome: {
          kind: "refund",
          amount: { amountMinor: 500, currency },
          summary: "Refund the kit",
        },
      },
      { authData: who },
    );

  it("a cases manager granted Dubai cannot refund a Riyadh order: not found, no refund made", async () => {
    const o = await paidOrder(W.riyadh.id, kitSar);
    const id = await caseOn(o.id);
    await expect(resolveWithRefund(id, "SAR", dubaiFinance)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await refundedOn(o.id)).toBe(0);
  });

  it("the same user refunds on a Dubai order", async () => {
    const o = await paidOrder(W.dubai.id, kitAed);
    const id = await caseOn(o.id);
    const done = await resolveWithRefund(id, "AED", dubaiFinance);
    expect(done.status).toBe("resolved");
  });
});
