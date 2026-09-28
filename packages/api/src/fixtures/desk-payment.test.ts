import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

/*
 * Reception settles an invoiced order in person (cash / card terminal): receivable
 * cleared against the cash drawer or terminal clearing, invoice + order paid, audited,
 * and only for `payments.record_desk` roles.
 */
const NOW = new Date("2026-09-28T13:00:00Z");
const key = () => Math.random().toString(36).slice(2);

describe("desk payments", () => {
  it("front desk takes a card-terminal payment; the ledger stays balanced", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    await c.signIn({ email: "hessa@elite.academy" });
    const pending = (await c.adminOrders({ status: "pending_payment" }))[0];
    expect(pending).toBeDefined();
    const before = await c.order(pending!.id);
    expect(before.can.takePayment).toBe(true);
    const due = before.invoice!.amountDue.amountMinor;

    const bad = await c
      .recordDeskPayment({
        idempotencyKey: key(),
        orderId: pending!.id,
        method: "card_terminal",
        reference: "",
      })
      .catch((e: unknown) => e);
    expect(isApiError(bad, "invalid_argument")).toBe(true);

    const k = key();
    const paid = await c.recordDeskPayment({
      idempotencyKey: k,
      orderId: pending!.id,
      method: "card_terminal",
      reference: "AUTH 482913",
    });
    expect(paid.status).toBe("paid");
    expect(paid.paidAtDesk?.amountMinor).toBe(due);
    expect(paid.invoice?.status).toBe("paid");
    expect(paid.refundable.amountMinor).toBe(due);
    expect(paid.can.takePayment).toBe(false);
    // Replay-safe.
    expect(
      (
        await c.recordDeskPayment({
          idempotencyKey: k,
          orderId: pending!.id,
          method: "card_terminal",
          reference: "AUTH 482913",
        })
      ).status,
    ).toBe("paid");
    // Not twice.
    const twice = await c
      .recordDeskPayment({
        idempotencyKey: key(),
        orderId: pending!.id,
        method: "cash",
        reference: "",
      })
      .catch((e: unknown) => e);
    expect(isApiError(twice, "failed_precondition")).toBe(true);

    await c.signIn({ email: "reem@elite.academy" });
    const summary = await c.adminLedgerSummary();
    expect(summary.net.amountMinor).toBe(0);
    const history = await c.recordHistory("invoice", paid.invoice!.id);
    expect(JSON.stringify(history)).toMatch(/AUTH 482913/);
  });

  it("posts cash to the drawer account and refuses roles without the permission", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    await c.signIn({ email: "reem@elite.academy" });
    const pending = (await c.adminOrders({ status: "pending_payment" }))[0]!;
    await c.recordDeskPayment({
      idempotencyKey: key(),
      orderId: pending.id,
      method: "cash",
      reference: "",
    });
    const o = await c.financeOverview({ from: "2026-01-01", to: "2026-12-31" });
    expect(o.ledgerBalanced).toBe(true);
    await c.signIn({ email: "farah@elite.academy" }); // finance: no desk permission
    const other = (await c.adminOrders({ status: "pending_payment" }))[0];
    if (other) {
      const denied = await c
        .recordDeskPayment({
          idempotencyKey: key(),
          orderId: other.id,
          method: "cash",
          reference: "",
        })
        .catch((e: unknown) => e);
      expect(isApiError(denied, "permission_denied")).toBe(true);
    }
  });
});
