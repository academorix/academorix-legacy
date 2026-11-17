import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { ApprovalRow, InvoiceRefRow } from "../../entities";
import { getOrm } from "../../orm";
import {
  onRefundChanged,
  onTransferChanged,
  onDocumentChanged,
  onInvoiceChanged,
} from "../../approvals";

describe("frontdesk ← commerce.refund-changed (approvals inbox)", () => {
  it("requested creates a pending approval; processed closes it; redelivery does not duplicate", async () => {
    const tenantId = newPublicId("tenant");
    const refundId = newPublicId("refund");
    const payerUserId = newPublicId("user");
    const base = {
      version: 1 as const,
      tenantId,
      refundId,
      orderId: null,
      invoiceId: null,
      payerUserId,
      amount: { amountMinor: 5000, currency: "AED" },
      destination: "card" as const,
    };

    // requested → pending
    await onRefundChanged({
      ...base,
      dedupeKey: "r1",
      kind: "requested",
      occurredAt: new Date().toISOString(),
    });
    const orm = await getOrm();
    let row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `refund:${refundId}` }),
    );
    expect(row).toMatchObject({
      id: `refund:${refundId}`,
      kind: "refund",
      status: "pending",
      priority: "normal",
    });

    // redelivery with same dedupeKey does not duplicate
    await onRefundChanged({
      ...base,
      dedupeKey: "r1",
      kind: "requested",
      occurredAt: new Date().toISOString(),
    });
    const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.find(ApprovalRow, { id: `refund:${refundId}` }),
    );
    expect(rows).toHaveLength(1);

    // processed → closed
    await onRefundChanged({
      ...base,
      dedupeKey: "r2",
      kind: "processed",
      occurredAt: new Date().toISOString(),
    });
    row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `refund:${refundId}` }),
    );
    expect(row?.status).toBe("closed");
  });

  it("failed is high priority; once decided (closed), a redelivered failed never reopens", async () => {
    const tenantId = newPublicId("tenant");
    const refundId = newPublicId("refund");
    const payerUserId = newPublicId("user");
    const base = {
      version: 1 as const,
      tenantId,
      refundId,
      orderId: null,
      invoiceId: null,
      payerUserId,
      amount: { amountMinor: 5000, currency: "AED" },
      destination: "card" as const,
    };

    // failed → pending, high priority
    await onRefundChanged({
      ...base,
      dedupeKey: "f1",
      kind: "failed",
      occurredAt: new Date().toISOString(),
    });
    const orm = await getOrm();
    let row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `refund:${refundId}` }),
    );
    expect(row).toMatchObject({
      status: "pending",
      priority: "high",
      payload: { event: "failed" },
    });

    // simulate decision (closed by staff)
    if (row) {
      row.status = "closed";
      row.payload = { ...row.payload, event: "failed" };
      await withTenant(orm, { tenantID: tenantId }, async (em) => {
        em.persist(row!);
        await em.flush();
      });
    }

    // redelivered failed does not reopen
    await onRefundChanged({
      ...base,
      dedupeKey: "f2",
      kind: "failed",
      occurredAt: new Date().toISOString(),
    });
    row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `refund:${refundId}` }),
    );
    expect(row?.status).toBe("closed");
  });

  it("tenant B's rows are untouched", async () => {
    const tenantA = newPublicId("tenant");
    const tenantB = newPublicId("tenant");
    const refundId = newPublicId("refund");
    const payerUserId = newPublicId("user");

    await onRefundChanged({
      version: 1,
      dedupeKey: "r-tenant-a",
      tenantId: tenantA,
      refundId,
      kind: "requested",
      orderId: null,
      invoiceId: null,
      payerUserId,
      amount: { amountMinor: 5000, currency: "AED" },
      destination: "card",
      occurredAt: new Date().toISOString(),
    });

    const orm = await getOrm();
    const rowsB = await withTenant(orm, { tenantID: tenantB }, (em) =>
      em.find(ApprovalRow, { kind: "refund" }),
    );
    expect(rowsB).toHaveLength(0);
  });
});

describe("frontdesk ← people.transfer-changed (approvals inbox)", () => {
  it("status requested creates pending; high priority when effectiveOn within 7 days; other status closes", async () => {
    const tenantId = newPublicId("tenant");
    const transferId = newPublicId("transfer");
    const athleteId = newPublicId("athlete");
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    const base = {
      version: 1 as const,
      tenantId,
      scopePath: "root.team",
      transferId,
      athleteId,
      athleteName: "Test Athlete",
      fromTeamName: "U10",
      toTeamName: "U12",
      fromBranchName: "Branch A",
      toBranchName: "Branch A",
      requestedByName: "Coach",
      requestedAt: new Date().toISOString(),
    };

    // requested, effective soon (< 7 days) → high priority
    await onTransferChanged({
      ...base,
      dedupeKey: "t1",
      status: "requested",
      effectiveOn: soon,
      occurredAt: new Date().toISOString(),
    });
    const orm = await getOrm();
    let row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `transfer:${transferId}` }),
    );
    expect(row).toMatchObject({
      id: `transfer:${transferId}`,
      kind: "transfer",
      status: "pending",
      priority: "high",
    });

    // another status closes it
    await onTransferChanged({
      ...base,
      dedupeKey: "t2",
      status: "approved",
      effectiveOn: soon,
      occurredAt: new Date().toISOString(),
    });
    row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `transfer:${transferId}` }),
    );
    expect(row?.status).toBe("closed");
  });

  it("effectiveOn beyond 7 days is normal priority", async () => {
    const tenantId = newPublicId("tenant");
    const transferId = newPublicId("transfer");
    const athleteId = newPublicId("athlete");
    const later = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    await onTransferChanged({
      version: 1,
      dedupeKey: "t3",
      tenantId,
      scopePath: "root.team",
      transferId,
      status: "requested",
      athleteId,
      athleteName: "Test Athlete",
      fromTeamName: "U10",
      toTeamName: "U12",
      fromBranchName: "Branch A",
      toBranchName: "Branch A",
      effectiveOn: later,
      requestedByName: "Coach",
      requestedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });

    const orm = await getOrm();
    const row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `transfer:${transferId}` }),
    );
    expect(row?.priority).toBe("normal");
  });

  it("tenant B's rows are untouched", async () => {
    const tenantA = newPublicId("tenant");
    const tenantB = newPublicId("tenant");
    const transferId = newPublicId("transfer");
    const athleteId = newPublicId("athlete");

    await onTransferChanged({
      version: 1,
      dedupeKey: "t-tenant-a",
      tenantId: tenantA,
      scopePath: "root.team",
      transferId,
      status: "requested",
      athleteId,
      athleteName: "Test Athlete",
      fromTeamName: "U10",
      toTeamName: "U12",
      fromBranchName: "Branch A",
      toBranchName: "Branch A",
      effectiveOn: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
      requestedByName: "Coach",
      requestedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });

    const orm = await getOrm();
    const rowsB = await withTenant(orm, { tenantID: tenantB }, (em) =>
      em.find(ApprovalRow, { kind: "transfer" }),
    );
    expect(rowsB).toHaveLength(0);
  });
});

describe("frontdesk ← people.document-changed (approvals inbox)", () => {
  it("state pending creates approval; medical_form is high priority; other state closes", async () => {
    const tenantId = newPublicId("tenant");
    const documentId = newPublicId("document");
    const athleteId = newPublicId("athlete");

    const base = {
      version: 1 as const,
      tenantId,
      scopePath: "root.team",
      documentId,
      athleteId,
      athleteName: "Test Athlete",
      type: "birth_certificate",
      label: null,
      expiresOn: null,
      uploadedByName: "Guardian",
      uploadedAt: new Date().toISOString(),
    };

    // pending → approval created
    await onDocumentChanged({
      ...base,
      dedupeKey: "d1",
      state: "pending",
      occurredAt: new Date().toISOString(),
    });
    const orm = await getOrm();
    let row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `document:${documentId}` }),
    );
    expect(row).toMatchObject({
      id: `document:${documentId}`,
      kind: "document",
      status: "pending",
      priority: "normal",
    });

    // other state closes
    await onDocumentChanged({
      ...base,
      dedupeKey: "d2",
      state: "verified",
      occurredAt: new Date().toISOString(),
    });
    row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `document:${documentId}` }),
    );
    expect(row?.status).toBe("closed");
  });

  it("medical_form is high priority", async () => {
    const tenantId = newPublicId("tenant");
    const documentId = newPublicId("document");
    const athleteId = newPublicId("athlete");

    await onDocumentChanged({
      version: 1,
      dedupeKey: "d3",
      tenantId,
      scopePath: "root.team",
      documentId,
      state: "pending",
      athleteId,
      athleteName: "Test Athlete",
      type: "medical_form",
      label: null,
      expiresOn: null,
      uploadedByName: "Guardian",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });

    const orm = await getOrm();
    const row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id: `document:${documentId}` }),
    );
    expect(row?.priority).toBe("high");
  });

  it("tenant B's rows are untouched", async () => {
    const tenantA = newPublicId("tenant");
    const tenantB = newPublicId("tenant");
    const documentId = newPublicId("document");
    const athleteId = newPublicId("athlete");

    await onDocumentChanged({
      version: 1,
      dedupeKey: "d-tenant-a",
      tenantId: tenantA,
      scopePath: "root.team",
      documentId,
      state: "pending",
      athleteId,
      athleteName: "Test Athlete",
      type: "birth_certificate",
      label: null,
      expiresOn: null,
      uploadedByName: "Guardian",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });

    const orm = await getOrm();
    const rowsB = await withTenant(orm, { tenantID: tenantB }, (em) =>
      em.find(ApprovalRow, { kind: "document" }),
    );
    expect(rowsB).toHaveLength(0);
  });
});

describe("frontdesk ← commerce.invoice-changed (walk-in balances)", () => {
  it("issued creates open InvoiceRefRow; paid closes it; voided closes it", async () => {
    const tenantId = newPublicId("tenant");
    const invoiceId = newPublicId("invoice");
    const payerUserId = newPublicId("user");

    const base = {
      version: 1 as const,
      tenantId,
      invoiceId,
      number: "INV-001",
      payerUserId,
      athleteId: null,
      scopePath: "root",
      total: { amountMinor: 10000, currency: "AED" },
      amountDue: { amountMinor: 10000, currency: "AED" },
      dueOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      dayOffset: 0,
    };

    // issued → open = true
    await onInvoiceChanged({
      ...base,
      dedupeKey: "i1",
      kind: "issued",
      occurredAt: new Date().toISOString(),
    });
    const orm = await getOrm();
    let row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(InvoiceRefRow, { invoiceId }),
    );
    expect(row).toMatchObject({
      invoiceId,
      open: true,
      amountDueMinor: 10000,
      currency: "AED",
    });

    // paid → open = false
    await onInvoiceChanged({
      ...base,
      dedupeKey: "i2",
      kind: "paid",
      amountDue: { amountMinor: 0, currency: "AED" },
      occurredAt: new Date().toISOString(),
    });
    row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(InvoiceRefRow, { invoiceId }),
    );
    expect(row?.open).toBe(false);
    expect(row?.amountDueMinor).toBe(0);

    // voided → open = false
    await onInvoiceChanged({
      ...base,
      dedupeKey: "i3",
      kind: "voided",
      amountDue: { amountMinor: 0, currency: "AED" },
      occurredAt: new Date().toISOString(),
    });
    row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(InvoiceRefRow, { invoiceId }),
    );
    expect(row?.open).toBe(false);
  });

  it("redelivery with same dedupeKey does not duplicate", async () => {
    const tenantId = newPublicId("tenant");
    const invoiceId = newPublicId("invoice");
    const payerUserId = newPublicId("user");

    await onInvoiceChanged({
      version: 1,
      dedupeKey: "i-redeliver",
      tenantId,
      kind: "issued",
      invoiceId,
      number: "INV-002",
      payerUserId,
      athleteId: null,
      scopePath: "root",
      total: { amountMinor: 10000, currency: "AED" },
      amountDue: { amountMinor: 10000, currency: "AED" },
      dueOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      dayOffset: 0,
      occurredAt: new Date().toISOString(),
    });

    await onInvoiceChanged({
      version: 1,
      dedupeKey: "i-redeliver",
      tenantId,
      kind: "issued",
      invoiceId,
      number: "INV-002",
      payerUserId,
      athleteId: null,
      scopePath: "root",
      total: { amountMinor: 10000, currency: "AED" },
      amountDue: { amountMinor: 10000, currency: "AED" },
      dueOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      dayOffset: 0,
      occurredAt: new Date().toISOString(),
    });

    const orm = await getOrm();
    const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.find(InvoiceRefRow, { invoiceId }),
    );
    expect(rows).toHaveLength(1);
  });

  it("tenant B's rows are untouched", async () => {
    const tenantA = newPublicId("tenant");
    const tenantB = newPublicId("tenant");
    const invoiceId = newPublicId("invoice");
    const payerUserId = newPublicId("user");

    await onInvoiceChanged({
      version: 1,
      dedupeKey: "i-tenant-a",
      tenantId: tenantA,
      kind: "issued",
      invoiceId,
      number: "INV-003",
      payerUserId,
      athleteId: null,
      scopePath: "root",
      total: { amountMinor: 10000, currency: "AED" },
      amountDue: { amountMinor: 10000, currency: "AED" },
      dueOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      dayOffset: 0,
      occurredAt: new Date().toISOString(),
    });

    const orm = await getOrm();
    const rowsB = await withTenant(orm, { tenantID: tenantB }, (em) => em.find(InvoiceRefRow, {}));
    expect(rowsB).toHaveLength(0);
  });
});
