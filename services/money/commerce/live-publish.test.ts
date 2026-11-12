import type { Mock } from "vitest";
import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { flushOutbox, stage } from "./outbox";
import { getOrm } from "./orm";
import { recordChanged, type RecordChangedV1 } from "../../platform/live/events";
import { makeWorld, type World } from "./test-world";
import type { InvoiceChangedV1 } from "./events";

/*
 * Live publish: after each invoice write, commerce announces a record-changed v1 notice
 * (ids only) so console tables refresh live. One test per kind.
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

  const payerUserId = newPublicId("user");

  /** The record-changed notices of one resource (the staff table's, or the payer's own). */
  const published = (resource: string): RecordChangedV1[] =>
    publishSpy.mock.calls
      .map((c) => c[0] as RecordChangedV1)
      .filter((m) => m.resource === resource);

  async function stageInvoice(kind: InvoiceChangedV1["kind"], invoiceId: string): Promise<void> {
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
  }

  it("invoice issued publishes record-changed with op=create", async () => {
    const invoiceId = newPublicId("invoice");
    await stageInvoice("issued", invoiceId);
    await flushOutbox(W.tenantId);

    expect(published("invoice")).toHaveLength(1);
    const call = published("invoice")[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "create",
    });
    // Assert no PII in the message
    expect(call).not.toHaveProperty("number");
    expect(call).not.toHaveProperty("total");
    expect(call).not.toHaveProperty("payerUserId");
    // The payer's own pay screens hear it too: one member-targeted notice, ids only.
    expect(published("payer_invoice")).toEqual([
      expect.objectContaining({
        tenantId: W.tenantId,
        scopePath: "member",
        userId: payerUserId,
        id: invoiceId,
        op: "create",
      }),
    ]);
    expect(published("payer_invoice")[0]).not.toHaveProperty("number");
  });

  it("invoice paid publishes record-changed with op=update", async () => {
    const invoiceId = newPublicId("invoice");
    await stageInvoice("paid", invoiceId);
    await flushOutbox(W.tenantId);

    expect(published("invoice")).toHaveLength(1);
    const call = published("invoice")[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "update",
    });
    // Assert no PII in the message
    expect(call).not.toHaveProperty("number");
    expect(call).not.toHaveProperty("total");
    expect(call).not.toHaveProperty("payerUserId");
  });

  it("invoice voided publishes record-changed with op=archive", async () => {
    const invoiceId = newPublicId("invoice");
    await stageInvoice("voided", invoiceId);
    await flushOutbox(W.tenantId);

    expect(published("invoice")).toHaveLength(1);
    const call = published("invoice")[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "archive",
    });
    // Assert no PII in the message
    expect(call).not.toHaveProperty("number");
    expect(call).not.toHaveProperty("total");
    expect(call).not.toHaveProperty("payerUserId");
  });

  it("invoice payment_failed publishes record-changed with op=update", async () => {
    const invoiceId = newPublicId("invoice");
    await stageInvoice("payment_failed", invoiceId);
    await flushOutbox(W.tenantId);

    expect(published("invoice")).toHaveLength(1);
    const call = published("invoice")[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "update",
    });
  });

  it("invoice reminder publishes record-changed with op=update", async () => {
    const invoiceId = newPublicId("invoice");
    await stageInvoice("reminder", invoiceId);
    await flushOutbox(W.tenantId);

    expect(published("invoice")).toHaveLength(1);
    const call = published("invoice")[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "update",
    });
  });

  it("invoice overdue publishes record-changed with op=update", async () => {
    const invoiceId = newPublicId("invoice");
    await stageInvoice("overdue", invoiceId);
    await flushOutbox(W.tenantId);

    expect(published("invoice")).toHaveLength(1);
    const call = published("invoice")[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      scopePath: W.rootPath,
      resource: "invoice",
      id: invoiceId,
      op: "update",
    });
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
