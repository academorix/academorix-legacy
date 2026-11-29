import { beforeAll, describe, expect, it } from "vitest";
import { commerce, config } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * F-03 (threat model, pilot): deciding a refund and recording its payout are checked at the refund's
 * own scope. A finance user granted one branch cannot act on another branch's refund (it answers
 * not_found, like an unknown id); the same user still acts on their own branch's refunds, and a
 * caller granted the whole academy still acts on both. Needs the Encore test environment.
 */

let W: World;
let dubaiFinance: ReturnType<typeof authAs>;
let dubaiRefund: string;
let riyadhRefund: string;
let kitAed: string;

async function refundIn(scopeId: string, kit: string): Promise<string> {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
  await commerce.recordDeskPayment(
    { idempotencyKey: idem(), id: o.id, method: "cash", reference: `C-${scopeId.slice(-6)}` },
    { authData: W.frontDesk },
  );
  return (
    await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 1_000,
        destination: "wallet",
        reason: "goodwill",
        note: "",
      },
      { authData: W.finance },
    )
  ).id;
}

const status = async (id: string) =>
  (await commerce.adminRefunds({}, { authData: W.owner })).refunds.find((r) => r.id === id)?.status;

beforeAll(async () => {
  W = await makeWorld("rfscope");
  // Orders and refunds are a module of their own (ACA-2235): switch it on for this academy.
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: W.tenantId,
      key: "payments",
      value: true,
      reason: "refund scope test",
    },
    { authData: { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const } },
  );
  dubaiFinance = authAs({
    tenantID: W.tenantId,
    grants: [grant("finance", W.dubai.path)],
    name: "Dubai Finance",
  });
  // Every refund above one minor unit waits for a second person, so each one stays pending here.
  await commerce.updateCommerceSettings(
    {
      idempotencyKey: idem(),
      patch: { refundApprovalThreshold: { amountMinor: 1, currency: "AED" } },
    },
    { authData: W.owner },
  );
  const product = async (currency: string) =>
    (
      await commerce.upsertProduct(
        {
          idempotencyKey: idem(),
          kind: "event",
          name: `Gala entry ${currency}`,
          description: "",
          priceMinor: 6_000,
          currency,
          returnWindowDays: null,
          variants: [],
          sessions: null,
          active: true,
        },
        { authData: W.owner },
      )
    ).id;
  // Each branch bills in its own currency (Dubai AED, Riyadh SAR).
  kitAed = await product("AED");
  const kitSar = await product("SAR");
  dubaiRefund = await refundIn(W.dubai.id, kitAed);
  riyadhRefund = await refundIn(W.riyadh.id, kitSar);
});

describe("the refund queue shows a caller only the refunds inside their grants", () => {
  it("a finance user granted Dubai sees the Dubai refund and not the Riyadh one", async () => {
    const ids = (await commerce.adminRefunds({}, { authData: dubaiFinance })).refunds.map(
      (r) => r.id,
    );
    expect(ids).toContain(dubaiRefund);
    expect(ids).not.toContain(riyadhRefund);
  });

  it("a caller granted the whole academy sees both, and may decide both", async () => {
    const rows = (await commerce.adminRefunds({}, { authData: W.admin })).refunds;
    expect(rows.find((r) => r.id === dubaiRefund)).toBeDefined();
    expect(rows.find((r) => r.id === riyadhRefund)).toBeDefined();
  });
});

describe("the reach is the refund permission, not any grant the caller holds", () => {
  // A finance user at Dubai who is also a guardian: the guardian grant is tenant-wide and is no staff scope.
  let mixed: ReturnType<typeof authAs>;
  beforeAll(() => {
    mixed = authAs({
      tenantID: W.tenantId,
      grants: [grant("finance", W.dubai.path), grant("parent_guardian", W.rootPath)],
      name: "Dubai Finance and guardian",
    });
  });

  it("does not widen the queue to the other branch", async () => {
    const ids = (await commerce.adminRefunds({}, { authData: mixed })).refunds.map((r) => r.id);
    expect(ids).toContain(dubaiRefund);
    expect(ids).not.toContain(riyadhRefund);
  });

  it("answers a Riyadh refund with not found, as for an unknown id, on decide and on payout", async () => {
    const r = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [riyadhRefund], approve: false },
      { authData: mixed },
    );
    expect(r.ok).toEqual([]);
    expect(r.failed[0]?.message).toMatch(/not found/);
    await expect(
      commerce.markRefundPaidOutEndpoint(
        { idempotencyKey: idem(), id: riyadhRefund, reference: "REF-2" },
        { authData: mixed },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await status(riyadhRefund)).toBe("pending_approval");
  });
});

describe("issuing a refund checks the order and the invoice it will be booked against", () => {
  it("a Dubai caller cannot pair a Dubai draft order with a Riyadh invoice", async () => {
    const riyadhNumber = (await commerce.adminRefunds({}, { authData: W.owner })).refunds.find(
      (r) => r.id === riyadhRefund,
    )?.invoiceNumber;
    const riyadhInvoice = (await commerce.adminInvoices({}, { authData: W.owner })).invoices.find(
      (i) => i.number === riyadhNumber,
    )!;
    const draft = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: kitAed, quantity: 1 }],
        submit: false,
      },
      { authData: W.owner },
    );
    const before = (await commerce.adminRefunds({}, { authData: W.owner })).refunds.length;
    await expect(
      commerce.issueRefund(
        {
          idempotencyKey: idem(),
          orderId: draft.id,
          invoiceId: riyadhInvoice.id,
          amountMinor: 1_000,
          destination: "wallet",
          reason: "goodwill",
          note: "",
        },
        { authData: dubaiFinance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await commerce.adminRefunds({}, { authData: W.owner })).refunds.length).toBe(before);
  });
});

describe("refund decisions and payouts are checked at the refund's scope", () => {
  it("a finance user granted Dubai cannot decide a Riyadh refund: not found, still waiting", async () => {
    const r = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [riyadhRefund], approve: false },
      { authData: dubaiFinance },
    );
    expect(r.ok).toEqual([]);
    expect(r.failed[0]?.message).toMatch(/not found/);
    expect(await status(riyadhRefund)).toBe("pending_approval");
  });

  it("nor record a payout on it", async () => {
    await expect(
      commerce.markRefundPaidOutEndpoint(
        { idempotencyKey: idem(), id: riyadhRefund, reference: "REF-1" },
        { authData: dubaiFinance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("the same user decides a refund of their own branch", async () => {
    const r = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [dubaiRefund], approve: false },
      { authData: dubaiFinance },
    );
    expect(r.failed).toEqual([]);
    expect(r.ok).toEqual([dubaiRefund]);
    expect(await status(dubaiRefund)).toBe("rejected");
  });

  it("a caller granted the whole academy still decides a refund of any branch", async () => {
    const r = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [riyadhRefund], approve: false },
      { authData: W.admin },
    );
    expect(r.failed).toEqual([]);
    expect(r.ok).toEqual([riyadhRefund]);
    expect(await status(riyadhRefund)).toBe("rejected");
  });
});
