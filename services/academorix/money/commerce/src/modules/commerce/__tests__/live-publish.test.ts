import type { Mock } from "vitest";
import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { flushOutbox, stage } from "../actions/outbox.action";
import { getOrm } from "../../../database/orm";
import {
  recordChanged,
  type RecordChangedV1,
} from "../../../../../../../platform/live/src/infra/topics";
import { makeWorld, type World } from "../../../__tests__/test-world";
import type { InvoiceChangedV1 } from "../../../infra/topics";

/*
 * Live publish: after each invoice write, commerce announces a record-changed v1 notice
 * (ids only) so console tables refresh live, then a member-targeted one so the payer's own pay
 * screens refresh. One test per kind.
 */

describe("live publish of invoice changes", () => {
  let W: World;
  let publishSpy: Mock;

  beforeEach(async () => {
    W = await makeWorld("live");
    publishSpy = vi.fn().mockResolvedValue("msg");
    vi.spyOn(recordChanged, "publish").mockImplementation(publishSpy);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Stages one invoice change; answers its payer's user id. */
  async function stageInvoice(kind: InvoiceChangedV1["kind"], invoiceId: string): Promise<string> {
    const payerUserId = newPublicId("user");
    const orm = await getOrm();
    await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      stage(em, W.tenantId, {
        topic: "invoice-changed",
        message: {
          version: 1,
          dedupeKey: `test-${kind}-${invoiceId}`,
          tenantId: W.tenantId,
          kind,
          invoiceId,
          number: "INV-001",
          payerUserId,
          athleteId: null,
          scopePath: W.rootPath,
          total: { amountMinor: 10_000, currency: "AED" },
          amountDue: { amountMinor: 10_000, currency: "AED" },
          dueOn: "2025-01-01",
          dayOffset: 0,
          occurredAt: new Date().toISOString(),
        },
      }),
    );
    return payerUserId;
  }

  /** The second notice is the payer's own: member-targeted at exactly that payer, ids only. */
  function expectPayerNotice(invoiceId: string, payerUserId: string, op: string): void {
    const notice = publishSpy.mock.calls[1]![0] as RecordChangedV1;
    expect(notice).toMatchObject({
      tenantId: W.tenantId,
      scopePath: "member",
      resource: "payer_invoice",
      id: invoiceId,
      op,
    });
    expect(notice.userId).toBe(payerUserId);
    expect(notice).not.toHaveProperty("number");
    expect(notice).not.toHaveProperty("total");
  }

  it("invoice issued publishes record-changed with op=create", async () => {
    const invoiceId = newPublicId("invoice");
    const payer = await stageInvoice("issued", invoiceId);
    await flushOutbox(W.tenantId);

    expect(publishSpy).toHaveBeenCalledTimes(2); // the table notice, then the payer's own
    const call = publishSpy.mock.calls[0]![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "create",
    });
    expectPayerNotice(invoiceId, payer, "create");
    // Assert no PII in the message
    expect(call).not.toHaveProperty("number");
    expect(call).not.toHaveProperty("total");
    expect(call).not.toHaveProperty("payerUserId");
  });

  it("invoice paid publishes record-changed with op=update", async () => {
    const invoiceId = newPublicId("invoice");
    const payer = await stageInvoice("paid", invoiceId);
    await flushOutbox(W.tenantId);

    expect(publishSpy).toHaveBeenCalledTimes(2); // the table notice, then the payer's own
    const call = publishSpy.mock.calls[0]![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "update",
    });
    expectPayerNotice(invoiceId, payer, "update");
    // Assert no PII in the message
    expect(call).not.toHaveProperty("number");
    expect(call).not.toHaveProperty("total");
    expect(call).not.toHaveProperty("payerUserId");
  });

  it("invoice voided publishes record-changed with op=archive", async () => {
    const invoiceId = newPublicId("invoice");
    const payer = await stageInvoice("voided", invoiceId);
    await flushOutbox(W.tenantId);

    expect(publishSpy).toHaveBeenCalledTimes(2); // the table notice, then the payer's own
    const call = publishSpy.mock.calls[0]![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "archive",
    });
    expectPayerNotice(invoiceId, payer, "archive");
    // Assert no PII in the message
    expect(call).not.toHaveProperty("number");
    expect(call).not.toHaveProperty("total");
    expect(call).not.toHaveProperty("payerUserId");
  });

  it("invoice payment_failed publishes record-changed with op=update", async () => {
    const invoiceId = newPublicId("invoice");
    const payer = await stageInvoice("payment_failed", invoiceId);
    await flushOutbox(W.tenantId);

    expect(publishSpy).toHaveBeenCalledTimes(2); // the table notice, then the payer's own
    const call = publishSpy.mock.calls[0]![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "update",
    });
    expectPayerNotice(invoiceId, payer, "update");
  });

  it("invoice reminder publishes record-changed with op=update", async () => {
    const invoiceId = newPublicId("invoice");
    const payer = await stageInvoice("reminder", invoiceId);
    await flushOutbox(W.tenantId);

    expect(publishSpy).toHaveBeenCalledTimes(2); // the table notice, then the payer's own
    const call = publishSpy.mock.calls[0]![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "update",
    });
    expectPayerNotice(invoiceId, payer, "update");
  });

  it("invoice overdue publishes record-changed with op=update", async () => {
    const invoiceId = newPublicId("invoice");
    const payer = await stageInvoice("overdue", invoiceId);
    await flushOutbox(W.tenantId);

    expect(publishSpy).toHaveBeenCalledTimes(2); // the table notice, then the payer's own
    const call = publishSpy.mock.calls[0]![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "update",
    });
    expectPayerNotice(invoiceId, payer, "update");
  });

  it("refund-changed does NOT publish record-changed", async () => {
    const refundId = newPublicId("refund");
    const orm = await getOrm();
    await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      stage(em, W.tenantId, {
        topic: "refund-changed",
        message: {
          version: 1,
          dedupeKey: `test-refund-${refundId}`,
          tenantId: W.tenantId,
          kind: "requested",
          refundId,
          orderId: null,
          invoiceId: null,
          payerUserId: newPublicId("user"),
          amount: { amountMinor: 5_000, currency: "AED" },
          destination: "wallet",
          occurredAt: new Date().toISOString(),
        },
      }),
    );
    await flushOutbox(W.tenantId);

    expect(publishSpy).not.toHaveBeenCalled();
  });
});
