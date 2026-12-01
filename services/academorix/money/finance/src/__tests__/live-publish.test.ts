import { newPublicId, fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { files, finance } from "~encore/clients";

import { onFileUploaded } from "../../../../../platform/files/src/modules/files/actions/scan.action";
import { careFiles } from "../../../../../platform/files/src/modules/files/services/bucket.service";
import { makeWorld, type World } from "../../../commerce/src/__tests__/test-world";
import { idem } from "#lib/testing";
import { runExportJob } from "../../../../../platform/files/src/__tests__/export-testing";

/*
 * Live publish tests: each endpoint that creates / updates a finance record
 * publishes a `record-changed` v1 notice (ids only) after the write commits.
 * A permission denial publishes nothing.
 */

const mockPublish = vi.fn().mockResolvedValue("msg");

// Mock the platform/live/events module
vi.mock("../../../../../platform/live/src/infra/topics", () => ({
  recordChanged: {
    publish: mockPublish,
  },
}));

let W: World;
let cat: string;
let vendor: string;
let coach: string;

beforeAll(async () => {
  W = await makeWorld("live");
  cat = (
    await finance.saveCategory(
      { idempotencyKey: idem(), code: "pitch_hire", name: "Pitch hire", vatReclaimable: true },
      { authData: W.owner },
    )
  ).id;
  vendor = (
    await finance.saveVendor(
      { idempotencyKey: idem(), name: "Marina Sports Fields LLC", taxNumber: "100222333400003" },
      { authData: W.owner },
    )
  ).id;
});

async function receiptFor(by: typeof W.owner) {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "expense_receipt",
      name: "invoice.pdf",
      mime: "application/pdf",
      sizeBytes: 5,
    },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", W.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "application/pdf" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: W.tenantId,
    fileId: up.file.id,
    purpose: "expense_receipt",
    ownerId: null,
    mime: "application/pdf",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return { fileId: up.file.id, name: "invoice.pdf", contentType: "application/pdf", sizeBytes: 5 };
}

const today = () => new Date().toISOString().slice(0, 10);

describe("live publish", () => {
  it("expense: submit publishes create", async () => {
    const receipt = await receiptFor(W.finance);
    const e = await finance.submitExpense(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat,
        payee: { kind: "vendor", vendorId: vendor },
        description: "Pitch hire",
        incurredOn: today(),
        totalMinor: 105_000,
        currency: "AED",
        vatRateBps: 500,
        receipt,
        taxInvoice: true,
      },
      { authData: W.finance },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "expense",
      id: e.id,
      op: "create",
    });
    expect(call.scopePath).toBe(W.dubai.path);
    expect(JSON.stringify(mockPublish.mock.calls)).not.toContain("Farah Finance");
  });

  it("expense: decide publishes update per expense", async () => {
    const receipt = await receiptFor(W.finance);
    const e1 = await finance.submitExpense(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat,
        payee: { kind: "vendor", vendorId: vendor },
        description: "Expense one",
        incurredOn: today(),
        totalMinor: 50_000,
        currency: "AED",
        vatRateBps: 500,
        receipt,
        taxInvoice: true,
      },
      { authData: W.finance },
    );
    const receipt2 = await receiptFor(W.finance);
    const e2 = await finance.submitExpense(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat,
        payee: { kind: "vendor", vendorId: vendor },
        description: "Expense two",
        incurredOn: today(),
        totalMinor: 60_000,
        currency: "AED",
        vatRateBps: 500,
        receipt: receipt2,
        taxInvoice: true,
      },
      { authData: W.finance },
    );
    mockPublish.mockClear();
    const result = await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [e1.id, e2.id], approve: true },
      { authData: W.owner },
    );
    expect(result.ok).toHaveLength(2);
    // NL5: the claimant also hears the decision, and their inbox refreshes through a
    // member-targeted notice of its own (ids only, to them alone). The expense notices are
    // still exactly one per decided expense.
    const calls = mockPublish.mock.calls.map((c) => c[0]);
    const expenseCalls = calls.filter((c) => c.resource === "expense");
    expect(expenseCalls).toHaveLength(2);
    const claimantNotices = calls.filter((x) => x.resource !== "expense");
    // The claimant's notice is there (a loop over none would pass), and every one is theirs.
    expect(claimantNotices.length).toBeGreaterThan(0);
    for (const c of claimantNotices)
      expect(c).toMatchObject({
        resource: "notification",
        scopePath: "member",
        userId: W.finance.userID,
        op: "create",
      });
    for (const [i, e] of [e1, e2].entries()) {
      const call = expenseCalls[i]!;
      expect(call).toMatchObject({
        version: 1,
        tenantId: W.tenantId,
        resource: "expense",
        id: e.id,
        op: "update",
      });
      expect(call.scopePath).toBe(W.dubai.path);
    }
    expect(JSON.stringify(mockPublish.mock.calls)).not.toContain("Farah Finance");
  });

  it("expense: pay publishes update", async () => {
    const receipt = await receiptFor(W.finance);
    const e = await finance.submitExpense(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat,
        payee: { kind: "vendor", vendorId: vendor },
        description: "Pay me",
        incurredOn: today(),
        totalMinor: 40_000,
        currency: "AED",
        vatRateBps: 500,
        receipt,
        taxInvoice: true,
      },
      { authData: W.finance },
    );
    await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [e.id], approve: true },
      { authData: W.owner },
    );
    mockPublish.mockClear();
    await finance.payExpenses({ idempotencyKey: idem(), ids: [e.id] }, { authData: W.finance });
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "expense",
      id: e.id,
      op: "update",
    });
    expect(call.scopePath).toBe(W.dubai.path);
  });

  it("expense_category: create publishes create", async () => {
    mockPublish.mockClear();
    const c = await finance.saveCategory(
      { idempotencyKey: idem(), code: "travel", name: "Travel", vatReclaimable: true },
      { authData: W.owner },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "expense_category",
      id: c.id,
      op: "create",
    });
    expect(call.scopePath).toBe(W.rootPath);
  });

  it("expense_category: update publishes update", async () => {
    mockPublish.mockClear();
    const c = await finance.saveCategory(
      {
        idempotencyKey: idem(),
        id: cat,
        code: "pitch_hire",
        name: "Pitch hire updated",
        vatReclaimable: false,
      },
      { authData: W.owner },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "expense_category",
      id: c.id,
      op: "update",
    });
  });

  it("vendor: create publishes create", async () => {
    mockPublish.mockClear();
    const v = await finance.saveVendor(
      { idempotencyKey: idem(), name: "New Vendor LLC", taxNumber: null },
      { authData: W.owner },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "vendor",
      id: v.id,
      op: "create",
    });
    expect(call.scopePath).toBe(W.rootPath);
  });

  it("vendor: update publishes update", async () => {
    mockPublish.mockClear();
    const v = await finance.saveVendor(
      { idempotencyKey: idem(), id: vendor, name: "Updated Vendor", taxNumber: null },
      { authData: W.owner },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "vendor",
      id: v.id,
      op: "update",
    });
  });

  it("pay_run: prepare publishes create", async () => {
    coach = newPublicId("staff");
    await finance.savePayProfile(
      {
        idempotencyKey: idem(),
        staffId: coach,
        displayName: "Omar Coach",
        branchScopeId: W.dubai.id,
        currency: "AED",
        startsOn: "2025-01-01",
        endsOn: null,
        salaryMonthlyMinor: 1_200_000,
        allowances: [{ label: "Transport", monthlyMinor: 50_000 }],
        perSessionMinor: 0,
        perMatchMinor: null,
        assistantRateBps: 10_000,
        commissionBps: 0,
        bank: {
          bankName: "Emirates NBD",
          accountName: "Omar Coach",
          iban: "AE070331234567890123456",
          routingCode: "302620122",
        },
        wpsPersonId: "10020030040050",
        active: true,
      },
      { authData: W.finance },
    );
    mockPublish.mockClear();
    const run = await finance.preparePayRun(
      { idempotencyKey: idem(), month: "2026-09", currency: "AED" },
      { authData: W.finance },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "pay_run",
      id: run.id,
      op: "create",
    });
    expect(call.scopePath).toBe(W.rootPath);
    expect(JSON.stringify(mockPublish.mock.calls)).not.toContain("Omar Coach");
  });

  it("pay_run: adjust publishes update", async () => {
    const runs = (await finance.payRuns({ authData: W.finance })).runs;
    const run = runs.find((r) => r.status === "draft");
    if (!run) throw new Error("no draft run");
    mockPublish.mockClear();
    await finance.adjustPayRun(
      {
        idempotencyKey: idem(),
        id: run.id,
        add: { staffId: coach, kind: "bonus", label: "Performance bonus", amountMinor: 100_000 },
      },
      { authData: W.finance },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "pay_run",
      id: run.id,
      op: "update",
    });
  });

  it("pay_run: approve publishes update", async () => {
    const runs = (await finance.payRuns({ authData: W.finance })).runs;
    const run = runs.find((r) => r.status === "draft");
    if (!run) throw new Error("no draft run");
    mockPublish.mockClear();
    await finance.approvePayRun({ idempotencyKey: idem(), id: run.id }, { authData: W.owner });
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "pay_run",
      id: run.id,
      op: "update",
    });
  });

  it("pay_run: export publishes update when status changes", async () => {
    const runs = (await finance.payRuns({ authData: W.finance })).runs;
    const run = runs.find((r) => r.status === "approved");
    if (!run) throw new Error("no approved run");
    await finance.updateFinanceSettings(
      {
        idempotencyKey: idem(),
        patch: { wpsEmployerId: "1000000000123", wpsEmployerRoutingCode: "302620122" },
      },
      { authData: W.owner },
    );
    mockPublish.mockClear();
    // Row 20.14: the export is a job; the run moves to exported when finance's worker ran it.
    const q = await finance.exportPayRun(
      { idempotencyKey: idem(), id: run.id, format: "bank_csv" },
      { authData: W.finance },
    );
    await runExportJob(W.finance, q.jobId, () =>
      finance.runFinanceJob({ jobId: q.jobId }, { authData: W.finance }),
    );
    expect(mockPublish).toHaveBeenCalled();
    // V2: the job's own progress also reaches the requester's live connection (the jobs centre),
    // and the finished job sends them a notification, so take the pay run's notice by resource
    // rather than the last publish. Those job notices go to the requester alone.
    const calls = mockPublish.mock.calls.map((c) => c[0] as Record<string, unknown>);
    for (const c of calls.filter((x) => x.resource === "background_job"))
      expect(c).toMatchObject({ scopePath: "member", userId: W.finance.userID, id: q.jobId });
    const call = calls.find((c) => c.resource === "pay_run");
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "pay_run",
      id: run.id,
      op: "update",
    });
  });

  it("pay_run: mark paid publishes update", async () => {
    const runs = (await finance.payRuns({ authData: W.finance })).runs;
    const run = runs.find((r) => r.status === "exported");
    if (!run) throw new Error("no exported run");
    mockPublish.mockClear();
    await finance.markPayRunPaid({ idempotencyKey: idem(), id: run.id }, { authData: W.finance });
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "pay_run",
      id: run.id,
      op: "update",
    });
  });

  it("recurring_expense: create publishes create", async () => {
    mockPublish.mockClear();
    const r = await finance.saveRecurringExpense(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat,
        payee: { kind: "vendor", vendorId: vendor },
        description: "Monthly lease",
        totalMinor: 50_000,
        vatRateBps: 500,
        cadence: "monthly",
        startsOn: today(),
        endsOn: null,
      },
      { authData: W.finance },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "recurring_expense",
      id: r.id,
      op: "create",
    });
    expect(call.scopePath).toBe(W.dubai.path);
  });

  it("recurring_expense: update publishes update", async () => {
    const list = await finance.recurringExpenses({ authData: W.finance });
    const existing = list.items[0];
    if (!existing) throw new Error("no recurring expense");
    mockPublish.mockClear();
    const r = await finance.saveRecurringExpense(
      {
        idempotencyKey: idem(),
        id: existing.id,
        branchScopeId: W.dubai.id,
        categoryId: cat,
        payee: { kind: "vendor", vendorId: vendor },
        description: "Updated lease",
        totalMinor: 55_000,
        vatRateBps: 500,
        cadence: "monthly",
        startsOn: today(),
        endsOn: null,
      },
      { authData: W.finance },
    );
    expect(mockPublish).toHaveBeenCalled();
    const call = mockPublish.mock.calls.at(-1)![0];
    expect(call).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      resource: "recurring_expense",
      id: r.id,
      op: "update",
    });
  });

  it("permission denied publishes nothing", async () => {
    mockPublish.mockClear();
    await expect(
      finance.saveCategory(
        { idempotencyKey: idem(), code: "nope", name: "Nope", vatReclaimable: false },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    expect(mockPublish).not.toHaveBeenCalled();
  });
});
