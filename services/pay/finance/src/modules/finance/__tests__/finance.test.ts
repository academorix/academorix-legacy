import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, files, finance, tenancy } from "~encore/clients";

import { onFileUploaded } from "../../../../../../platform/files/src/modules/files/actions/scan.action";
import { careFiles } from "../../../../../../platform/files/src/infra/buckets";
import type { AuthData } from "#lib/auth-data";
import {
  makeWorld,
  noSessionCallers,
  supportSession,
  type World,
} from "../../../../../commerce/src/__tests__/test-world";
import { idem, outcomeOf } from "#lib/testing";
import { runExportJob } from "../../../../../../platform/files/src/__tests__/export-testing";
import { ExpenseRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Ported from the retired fixture adapter's finance tests: expenses (VAT split + reclaim, four
 * eyes, the large-expense threshold, own reimbursement), payment, pay profiles (masked bank
 * details), pay runs (four eyes, bank CSV / WPS SIF), and the P&L read from the one ledger —
 * which nets to zero with commerce's postings.
 */

const IBAN = "AE070331234567890123456"; // the published example IBAN (checksum-valid), not a real account

let W: World;
let cat: string;
let entertainment: string;
let vendor: string;
let unregistered: string;

beforeAll(async () => {
  W = await makeWorld("fin");
  cat = (
    await finance.saveCategory(
      { idempotencyKey: idem(), code: "pitch_hire", name: "Pitch hire", vatReclaimable: true },
      { authData: W.owner },
    )
  ).id;
  entertainment = (
    await finance.saveCategory(
      {
        idempotencyKey: idem(),
        code: "entertainment",
        name: "Entertainment",
        vatReclaimable: false,
      },
      { authData: W.owner },
    )
  ).id;
  vendor = (
    await finance.saveVendor(
      { idempotencyKey: idem(), name: "Marina Sports Fields LLC", taxNumber: "100222333400003" },
      { authData: W.owner },
    )
  ).id;
  unregistered = (
    await finance.saveVendor(
      { idempotencyKey: idem(), name: "Corner Café", taxNumber: null },
      { authData: W.owner },
    )
  ).id;
});

/** A real, clean `expense_receipt` upload by `by` (the service checks purpose, uploader and scan). */
async function receiptFor(by: AuthData) {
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

async function submit(by = W.finance, over: Record<string, unknown> = {}) {
  return finance.submitExpense(
    {
      idempotencyKey: idem(),
      branchScopeId: W.dubai.id,
      categoryId: cat,
      payee: { kind: "vendor", vendorId: vendor },
      description: "Pitch hire — September",
      incurredOn: today(),
      totalMinor: 105_000,
      currency: "AED",
      vatRateBps: 500,
      receipt: await receiptFor(by),
      taxInvoice: true,
      ...over,
    },
    { authData: by },
  );
}

async function ledger() {
  return (await commerce.ledgerTransactions({ from: null, to: null }, { authData: W.owner }))
    .transactions;
}

describe("expenses", () => {
  it("splits VAT and reclaims it with a tax invoice from a registered vendor", async () => {
    const e = await submit();
    expect(e.net.amountMinor).toBe(100_000);
    expect(e.vat.amountMinor).toBe(5_000);
    expect(e.payee).toMatchObject({ kind: "vendor", name: "Marina Sports Fields LLC" });
    expect(e.category).toMatchObject({ code: "pitch_hire", name: "Pitch hire" });
    expect(e.vatReclaimable).toBe(true);
  });

  it("no reclaim for a non-reclaimable category or an unregistered supplier", async () => {
    expect((await submit(W.finance, { categoryId: entertainment })).vatReclaimable).toBe(false);
    expect(
      (await submit(W.finance, { payee: { kind: "vendor", vendorId: unregistered } }))
        .vatReclaimable,
    ).toBe(false);
  });

  it("four eyes: the submitter can't approve; another approver accrues it to the ledger", async () => {
    const e = await submit(W.finance);
    const self = await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [e.id], approve: true },
      { authData: W.finance },
    );
    expect(self.failed[0]?.message).toMatch(/someone else must approve/);
    const ok = await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [e.id], approve: true },
      { authData: W.owner },
    );
    expect(ok.ok).toEqual([e.id]);
    const accrual = (await ledger()).find(
      (t) => t.expenseId === e.id && t.kind === "expense_accrued",
    );
    expect(accrual?.entries).toEqual(
      expect.arrayContaining([
        { account: "expense:pitch_hire", amountMinor: 100_000, currency: "AED" },
        { account: "vat_input", amountMinor: 5_000, currency: "AED" },
        { account: `payable:${vendor}`, amountMinor: -105_000, currency: "AED" },
      ]),
    );
    expect(accrual?.costCentre).toBe(W.dubai.path);
    const paid = await finance.payExpenses(
      { idempotencyKey: idem(), ids: [e.id] },
      { authData: W.finance },
    );
    expect(paid.ok).toEqual([e.id]);
    expect((await ledger()).some((t) => t.expenseId === e.id && t.kind === "expense_paid")).toBe(
      true,
    );
  });

  it("over the threshold only expenses.approve_large (owner / admin) may approve", async () => {
    const e = await submit(W.admin, { totalMinor: 630_000 });
    const byFinance = await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [e.id], approve: true },
      { authData: W.finance },
    );
    expect(byFinance.failed[0]?.message).toMatch(/threshold/);
    expect(
      (
        await finance.decideExpenses(
          { idempotencyKey: idem(), ids: [e.id], approve: true },
          { authData: W.owner },
        )
      ).ok,
    ).toEqual([e.id]);
  });

  it("you can't approve your own reimbursement", async () => {
    const e = await submit(W.admin, {
      payee: { kind: "staff", staffId: newPublicId("staff"), userId: W.finance.userID },
      totalMinor: 5_000,
    });
    const r = await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [e.id], approve: true },
      { authData: W.finance },
    );
    expect(r.failed[0]?.message).toMatch(/own reimbursement/);
  });

  it("a rejection needs a reason", async () => {
    const e = await submit(W.admin);
    const r = await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [e.id], approve: false },
      { authData: W.owner },
    );
    expect(r.failed[0]?.message).toMatch(/why/);
  });

  it("validates drafts (description, a future date, a missing receipt) before writing", async () => {
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    for (const over of [{ description: "x" }, { incurredOn: future }, { receipt: null }])
      await expect(submit(W.finance, over)).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("refuses a receipt that isn't the caller's own clean expense_receipt upload", async () => {
    const theirs = await receiptFor(W.owner);
    await expect(submit(W.finance, { receipt: theirs })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      submit(W.finance, { receipt: { ...theirs, fileId: newPublicId("file") } }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a create never takes over another category's code; an archived vendor takes no new bills", async () => {
    await expect(
      finance.saveCategory(
        { idempotencyKey: idem(), code: "pitch_hire", name: "Imposter", vatReclaimable: false },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "already_exists" });
    const cats = (await finance.categories({ authData: W.owner })).categories;
    expect(cats.find((c) => c.code === "pitch_hire")?.name).toBe("Pitch hire");

    const gone = (
      await finance.saveVendor(
        { idempotencyKey: idem(), name: "Closed Supplier LLC", taxNumber: null },
        { authData: W.owner },
      )
    ).id;
    await finance.saveVendor(
      {
        idempotencyKey: idem(),
        id: gone,
        name: "Closed Supplier LLC",
        taxNumber: null,
        archived: true,
      },
      { authData: W.owner },
    );
    await expect(
      submit(W.finance, { payee: { kind: "vendor", vendorId: gone } }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("payroll", () => {
  let coach: string;

  beforeAll(async () => {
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
          iban: IBAN,
          routingCode: "302620122",
        },
        wpsPersonId: "10020030040050",
        active: true,
      },
      { authData: W.finance },
    );
    await finance.updateFinanceSettings(
      {
        idempotencyKey: idem(),
        patch: { wpsEmployerId: "1000000000123", wpsEmployerRoutingCode: "302620122" },
      },
      { authData: W.owner },
    );
  });

  it("reads mask the IBAN and the MOL id", async () => {
    const p = (await finance.payProfiles({ authData: W.finance })).profiles.find(
      (x) => x.staff.id === coach,
    )!;
    expect(p.bank?.ibanMasked).toBe("AE07 •••• 3456");
    expect(JSON.stringify(p)).not.toContain(IBAN);
    expect(p.wpsPersonIdMasked).toMatch(/•+ ?0050$/);
  });

  it("prepare → four-eyes approve → export (bank CSV + WPS SIF) → paid; ledger postings per branch", async () => {
    const run = await finance.preparePayRun(
      { idempotencyKey: idem(), month: "2026-08", currency: "AED" },
      { authData: W.finance },
    );
    const slip = run.payslips.find((s) => s.staff.id === coach)!;
    expect(slip.gross.amountMinor).toBe(1_250_000);
    expect(slip.fixed.amountMinor).toBe(1_250_000);
    expect(slip.bank?.ibanMasked).toBe("AE07 •••• 3456");
    expect(JSON.stringify(run)).not.toContain(IBAN);
    const adjusted = await finance.adjustPayRun(
      {
        idempotencyKey: idem(),
        id: run.id,
        add: { staffId: coach, kind: "bonus", label: "Tournament bonus", amountMinor: 100_000 },
      },
      { authData: W.finance },
    );
    const bonus = adjusted.payslips.find((s) => s.staff.id === coach)!.adjustments[0]!;
    expect(bonus).toMatchObject({ kind: "bonus", amount: { amountMinor: 100_000 } });
    // A second adjustment, removed again: the payslip recalculates both ways.
    const withDeduction = await finance.adjustPayRun(
      {
        idempotencyKey: idem(),
        id: run.id,
        add: { staffId: coach, kind: "deduction", label: "Kit advance", amountMinor: 20_000 },
      },
      { authData: W.finance },
    );
    const ded = withDeduction.payslips
      .find((s) => s.staff.id === coach)!
      .adjustments.find((x) => x.kind === "deduction")!;
    const removed = await finance.adjustPayRun(
      { idempotencyKey: idem(), id: run.id, remove: ded.id },
      { authData: W.finance },
    );
    expect(removed.payslips.find((s) => s.staff.id === coach)!.adjustments).toHaveLength(1);
    expect(removed.net.amountMinor).toBe(adjusted.net.amountMinor);
    await expect(
      finance.adjustPayRun(
        { idempotencyKey: idem(), id: run.id, remove: ded.id },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      finance.approvePayRun({ idempotencyKey: idem(), id: run.id }, { authData: W.finance }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const approved = await finance.approvePayRun(
      { idempotencyKey: idem(), id: run.id },
      { authData: W.owner },
    );
    expect(approved.status).toBe("approved");
    expect(approved.net.amountMinor).toBeGreaterThanOrEqual(1_350_000);
    // Row 20.14: the request answers a job; finance's worker builds the file for the starter.
    const exported = async (format: "bank_csv" | "wps_sif") => {
      const q = await finance.exportPayRun(
        { idempotencyKey: idem(), id: run.id, format },
        { authData: W.finance },
      );
      const file = await runExportJob(W.finance, q.jobId, () =>
        finance.runFinanceJob({ jobId: q.jobId }, { authData: W.finance }),
      );
      if (!file) throw new Error(`the ${format} export made no file`);
      return file;
    };
    const csv = await exported("bank_csv");
    expect(csv.content).toContain(IBAN);
    const sif = await exported("wps_sif");
    expect(sif.content).toMatch(/^EDR,10020030040050,302620122,AE070331234567890123456/m);
    expect(sif.content).toMatch(/^SCR,1000000000123,/m);
    // The full values never reach the idempotency store or the audit outbox.
    const leaked = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT ((SELECT COUNT(*) FROM financial_idempotency WHERE response::text LIKE ?) +
                 (SELECT COUNT(*) FROM event_outbox WHERE payload::text LIKE ?))::text AS n`,
        [`%${IBAN}%`, `%${IBAN}%`],
      ),
    );
    expect(leaked[0]!.n).toBe("0");
    const paid = await finance.markPayRunPaid(
      { idempotencyKey: idem(), id: run.id },
      { authData: W.finance },
    );
    expect(paid.status).toBe("paid");
    const txns = (await ledger()).filter((t) => t.payRunId === run.id);
    expect(txns.map((t) => t.kind).sort()).toEqual(["payroll_accrued", "payroll_paid"]);
    for (const t of txns) expect(t.entries.reduce((s, e) => s + e.amountMinor, 0)).toBe(0);
  });

  it("refuses a chat's write and an outside app the payroll export (ACA-3978)", async () => {
    const run = await finance.preparePayRun(
      { idempotencyKey: idem(), month: "2026-05", currency: "AED" },
      { authData: W.finance },
    );
    await finance.approvePayRun({ idempotencyKey: idem(), id: run.id }, { authData: W.owner });
    for (const [who, authData] of Object.entries(noSessionCallers(W.finance)))
      for (const format of ["bank_csv", "wps_sif"] as const)
        expect(
          await outcomeOf(
            finance.exportPayRun({ idempotencyKey: idem(), id: run.id, format }, { authData }),
          ),
          `${who} ${format}`,
        ).toBe("step_up_required");
  });

  it("refuses a support session the payroll export at the guard; nothing is written (ACA-3978 p2)", async () => {
    // finance mounts impersonationGuard and exportPayRun is tagged `financial`: a support session
    // is refused there, before the handler runs, with or without security.stepUpPolicy. The
    // handler's own refusal (requireStepUpFor, defence in depth) is proven in service-kit
    // step-up-policy.test.ts.
    const run = await finance.preparePayRun(
      { idempotencyKey: idem(), month: "2026-09", currency: "AED" },
      { authData: W.finance },
    );
    await finance.approvePayRun({ idempotencyKey: idem(), id: run.id }, { authData: W.owner });
    const authData = supportSession(W.finance);
    for (const format of ["bank_csv", "wps_sif"] as const)
      expect(
        await outcomeOf(
          finance.exportPayRun({ idempotencyKey: idem(), id: run.id, format }, { authData }),
        ),
        format,
      ).toBe("support_session_financial_refused");
    // Nothing was written: no export job was queued, so the run is still approved, not exported.
    const after = (await finance.payRuns({ authData: W.finance })).runs.find(
      (r) => r.id === run.id,
    );
    expect(after?.status).toBe("approved");
  });

  it("the preparer can't approve their own run (four eyes)", async () => {
    const run = await finance.preparePayRun(
      { idempotencyKey: idem(), month: "2026-07", currency: "AED" },
      { authData: W.owner },
    );
    await expect(
      finance.approvePayRun({ idempotencyKey: idem(), id: run.id }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("contract views", () => {
  it("setup: currency, categories, vendors with what they're owed, the caller's abilities", async () => {
    const s = await finance.financeSetup({ authData: W.finance });
    expect(s.currency).toBe("AED");
    expect(s.categories.map((c) => c.code)).toContain("pitch_hire");
    const v = s.vendors.find((x) => x.id === vendor)!;
    expect(v.owed.currency).toBe("AED");
    expect(v.owed.amountMinor).toBeGreaterThanOrEqual(0);
    expect(s.can).toMatchObject({ submit: true, approveLarge: false, approvePayroll: false });
    expect(s.vatRates.map((r) => r.bps)).toEqual([500, 1500, 0]);
  });

  it("payroll preview: what the month would pay, nothing saved", async () => {
    const before = (await finance.payRuns({ authData: W.finance })).runs.length;
    const p = await finance.payrollPreview({ month: "2026-06" }, { authData: W.finance });
    expect(p.payslips.length).toBeGreaterThan(0);
    for (const s of p.payslips) expect(s.adjustments).toEqual([]);
    expect((await finance.payRuns({ authData: W.finance })).runs).toHaveLength(before);
    await expect(
      finance.payrollPreview({ month: "2999-01" }, { authData: W.finance }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a submitter who can only file claims gets vendors as a picker, never what one is owed (MB-8)", async () => {
    const setup = await finance.financeSetup({ authData: W.frontDesk });
    const listed = (await finance.vendors({ authData: W.frontDesk })).vendors;
    for (const list of [setup.vendors, listed]) {
      expect(list.map((v) => v.id)).toEqual(expect.arrayContaining([vendor]));
      for (const v of list) {
        expect(v).toMatchObject({ archived: false, taxNumber: null, documentFileIds: [] });
        expect(v.owed.amountMinor).toBe(0);
      }
    }
    // Finance still sees every vendor with its tax number.
    const wide = (await finance.financeSetup({ authData: W.finance })).vendors;
    expect(wide.find((v) => v.id === vendor)?.taxNumber).toBe("100222333400003");
    expect(
      (await finance.vendors({ authData: W.finance })).vendors.find((v) => v.id === vendor)
        ?.taxNumber,
    ).toBe("100222333400003");
  });

  it("a front-desk submitter sees only their own claims", async () => {
    const mine = await submit(W.frontDesk, { description: "Desk printer paper" });
    const other = await submit(W.finance);
    const list = (await finance.expenses({}, { authData: W.frontDesk })).expenses.map((e) => e.id);
    expect(list).toContain(mine.id);
    expect(list).not.toContain(other.id);
  });

  it("each claim says whose it is: mine and submittedById, from the server (ACA-763)", async () => {
    const desk = await submit(W.frontDesk, { description: "Desk stamps" });
    const fin = await submit(W.finance);
    const all = (await finance.expenses({}, { authData: W.finance })).expenses;
    expect(all.find((e) => e.id === desk.id)).toMatchObject({
      submittedById: W.frontDesk.userID,
      mine: false,
    });
    expect(all.find((e) => e.id === fin.id)).toMatchObject({
      submittedById: W.finance.userID,
      mine: true,
    });
    const own = (await finance.expenses({}, { authData: W.frontDesk })).expenses;
    expect(own.length).toBeGreaterThan(0);
    for (const e of own) expect(e).toMatchObject({ submittedById: W.frontDesk.userID, mine: true });
    expect(await finance.expense({ id: desk.id }, { authData: W.frontDesk })).toMatchObject({
      mine: true,
    });
  });

  it("a submitter without expenses.view cannot file a claim for another person (F42)", async () => {
    // With no staff record of their own the submitter is refused, and told so.
    await expect(
      submit(W.frontDesk, {
        description: "Desk printer paper",
        payee: { kind: "staff", staffId: newPublicId("staff") },
      }),
    ).rejects.toMatchObject({ code: "permission_denied", message: /no staff record/ });
    const mine = await tenancy.saveStaff(
      {
        userId: W.frontDesk.userID!,
        name: "Hessa Desk",
        title: "Front desk",
        email: "hessa.desk@example.test",
      },
      { authData: W.owner },
    );
    const otherUser = newPublicId("user");
    const other = await tenancy.saveStaff(
      {
        userId: otherUser,
        name: "Someone Else",
        title: "Coach",
        email: "someone.else@example.test",
      },
      { authData: W.owner },
    );
    const claimFor = (staffId: string) =>
      submit(W.frontDesk, { description: "Desk printer paper", payee: { kind: "staff", staffId } });
    // The server ties the payee to the caller: another person's staff record is refused.
    await expect(claimFor(other.staffId)).rejects.toMatchObject({
      code: "permission_denied",
    });
    // A request that names the caller's own record works, and the payee stays the caller.
    const own = await claimFor(mine.staffId);
    expect(own.payee).toMatchObject({ kind: "staff", staffId: mine.staffId });
    expect(await payeeUserOf(own.id)).toBe(W.frontDesk.userID!);
    // A client-sent user id is ignored on this path: the payee user is the caller.
    const spoofed = await submit(W.frontDesk, {
      description: "Desk printer paper",
      payee: { kind: "staff", staffId: mine.staffId, userId: newPublicId("user") },
    });
    expect(await payeeUserOf(spoofed.id)).toBe(W.frontDesk.userID!);
    // A person with a second staff record may file for either of their own records (not only the first match).
    const second = await tenancy.saveStaff(
      {
        userId: W.frontDesk.userID!,
        name: "Hessa Desk (second record)",
        title: "Front desk",
        email: "hessa.desk2@example.test",
      },
      { authData: W.owner },
    );
    const viaSecond = await claimFor(second.staffId);
    expect(viaSecond.payee).toMatchObject({ kind: "staff", staffId: second.staffId });
    // Still refused for someone else's record after the second one exists.
    await expect(claimFor(other.staffId)).rejects.toMatchObject({ code: "permission_denied" });
    // The payee picker gets the same rule: the submitter sees only their own staff records,
    // finance sees everyone.
    const deskStaff = (await finance.financeSetup({ authData: W.frontDesk })).staff.map(
      (x) => x.id,
    );
    expect(deskStaff).toEqual(expect.arrayContaining([mine.staffId, second.staffId]));
    expect(deskStaff).not.toContain(other.staffId);
    const financeStaff = (await finance.financeSetup({ authData: W.finance })).staff.map(
      (x) => x.id,
    );
    expect(financeStaff).toEqual(expect.arrayContaining([mine.staffId, other.staffId]));
    // A manager with expenses.view still files a claim for a staff member.
    const byManager = await submit(W.finance, {
      description: "Coach kit, claimed by finance",
      payee: { kind: "staff", staffId: other.staffId },
    });
    expect(byManager.payee).toMatchObject({ kind: "staff", staffId: other.staffId });
    // The directory decides the payee user for a manager too, never a client-sent user id.
    const byManagerSpoofed = await submit(W.finance, {
      description: "Coach kit, claimed by finance",
      payee: { kind: "staff", staffId: other.staffId, userId: W.finance.userID! },
    });
    expect(await payeeUserOf(byManagerSpoofed.id)).toBe(otherUser);
    // An unknown staff id is refused while the directory has entries, even with a user id sent.
    await expect(
      submit(W.finance, {
        description: "Coach kit, claimed by finance",
        payee: { kind: "staff", staffId: newPublicId("staff"), userId: W.finance.userID! },
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a submitter without expenses.view reads only their own claims, by list and by id; submittedById reaches no one else (M9, ACA-814)", async () => {
    const own = await submit(W.frontDesk, { description: "Desk tape" });
    const others = [
      await submit(W.finance, { description: "Finance paper" }),
      await submit(W.owner, { description: "Owner coffee" }),
    ];
    // The list: every row is theirs, none of the others', and each carries only an id (never a name or e-mail) for the submitter.
    const list = (await finance.expenses({}, { authData: W.frontDesk })).expenses;
    expect(list.map((e) => e.id)).toContain(own.id);
    for (const o of others) expect(list.map((e) => e.id)).not.toContain(o.id);
    expect(list.every((e) => e.submittedById === W.frontDesk.userID && e.mine)).toBe(true);
    expect(JSON.stringify(list)).not.toContain(W.finance.userID);
    expect(JSON.stringify(list)).not.toContain(W.owner.userID);
    // One claim by id: their own opens, another's is not found (no hint that it exists).
    expect((await finance.expense({ id: own.id }, { authData: W.frontDesk })).mine).toBe(true);
    for (const o of others)
      await expect(finance.expense({ id: o.id }, { authData: W.frontDesk })).rejects.toMatchObject({
        code: "not_found",
      });
  });

  it("each claim says who submitted it and whether it is the caller's own (M9)", async () => {
    const own = await submit(W.frontDesk, { description: "Desk stapler" });
    const theirs = await submit(W.finance, { description: "Finance toner" });
    // A submitter sees only their own claims, all marked mine.
    const mineOnly = (await finance.expenses({}, { authData: W.frontDesk })).expenses;
    expect(mineOnly.length).toBeGreaterThan(0);
    expect(mineOnly.every((e) => e.mine && e.submittedById === W.frontDesk.userID)).toBe(true);
    // A holder of expenses.view sees every claim, and only their own are `mine`.
    const all = (await finance.expenses({}, { authData: W.owner })).expenses;
    expect(all.find((e) => e.id === own.id)).toMatchObject({
      mine: false,
      submittedById: W.frontDesk.userID,
    });
    expect(all.find((e) => e.id === theirs.id)).toMatchObject({
      mine: false,
      submittedById: W.finance.userID,
    });
    const ownersOwn = await submit(W.owner, { description: "Owner pens" });
    expect(
      (await finance.expenses({}, { authData: W.owner })).expenses.find(
        (e) => e.id === ownersOwn.id,
      ),
    ).toMatchObject({ mine: true, submittedById: W.owner.userID });
  });
});

/** The payee user stored on an expense (the self-approve and self-pay checks read it). */
async function payeeUserOf(expenseId: string): Promise<string | null> {
  const row = await withTenant(await getOrm(), W.owner, (em) =>
    em.findOneOrFail(ExpenseRow, { id: expenseId as never }),
  );
  return (row.payeeUserId as string | null) ?? null;
}

describe("recurring expenses", () => {
  it("raises every due occurrence once, as submitted expenses carrying the template id", async () => {
    const start = new Date(Date.now() - 70 * 86_400_000).toISOString().slice(0, 10);
    const r = await finance.saveRecurringExpense(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat,
        payee: { kind: "vendor", vendorId: vendor },
        description: "Pitch lease",
        totalMinor: 210_000,
        vatRateBps: 500,
        cadence: "monthly",
        startsOn: start,
        endsOn: null,
      },
      { authData: W.finance },
    );
    expect(r.generated).toBeGreaterThanOrEqual(3);
    expect(r.nextOn! > start).toBe(true);
    expect(r.payee).toMatchObject({ kind: "vendor", name: "Marina Sports Fields LLC" });
    const raised = (await finance.expenses({}, { authData: W.owner })).expenses.filter(
      (e) => e.recurringId === r.id,
    );
    expect(raised).toHaveLength(r.generated);
    expect(raised.every((e) => e.status === "submitted" && e.total.amountMinor === 210_000)).toBe(
      true,
    );
    // Reading again raises nothing new.
    const list = await finance.recurringExpenses({ authData: W.owner });
    expect(list.items.find((x) => x.id === r.id)!.generated).toBe(r.generated);
    // An edit changes future occurrences only; cadence + start are kept.
    const paused = await finance.saveRecurringExpense(
      {
        idempotencyKey: idem(),
        id: r.id,
        branchScopeId: W.dubai.id,
        categoryId: cat,
        payee: { kind: "vendor", vendorId: vendor },
        description: "Pitch lease",
        totalMinor: 220_000,
        vatRateBps: 500,
        cadence: "yearly",
        startsOn: start,
        endsOn: null,
        active: false,
      },
      { authData: W.finance },
    );
    expect(paused).toMatchObject({ cadence: "monthly", active: false, nextOn: null });
    expect(paused.total.amountMinor).toBe(220_000);
  });

  it("only expenses.manage may save a template", async () => {
    await expect(
      finance.saveRecurringExpense(
        {
          idempotencyKey: idem(),
          branchScopeId: W.dubai.id,
          categoryId: cat,
          payee: { kind: "vendor", vendorId: vendor },
          description: "Nope",
          totalMinor: 1_000,
          vatRateBps: 0,
          cadence: "monthly",
          startsOn: today(),
          endsOn: null,
        },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("P&L from the ledger", () => {
  it("expenses and payroll by cost centre; the whole ledger nets to zero", async () => {
    const from = "2026-01-01";
    const to = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const r = await finance.pnl({ from, to, currency: "AED" }, { authData: W.owner });
    expect(r.total.expensesMinor).toBeGreaterThan(0);
    expect(r.total.payrollMinor).toBeGreaterThanOrEqual(1_350_000);
    expect(r.total.netMinor).toBe(
      r.total.revenueMinor - r.total.refundsMinor - r.total.expensesMinor - r.total.payrollMinor,
    );
    expect(r.branches.some((b) => b.branchId === W.dubai.path)).toBe(true);
    const s = await commerce.adminLedgerSummary({ authData: W.owner });
    for (const x of s.summaries) expect(x.net.amountMinor).toBe(0);
  });
});

describe("ledger journal export (row 2.60)", () => {
  it("one row per entry; debits equal credits for the period", async () => {
    const from = "2026-01-01";
    const to = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const q = await finance.exportLedgerJournal({ from, to }, { authData: W.owner });
    const f = await runExportJob(W.owner, q.jobId, () =>
      finance.runFinanceJob({ jobId: q.jobId }, { authData: W.owner }),
    );
    if (!f) throw new Error("the ledger export made no file");
    expect(f.contentType).toBe("text/csv");
    expect(f.filename).toBe(`ledger-${from}-to-${to}.csv`);
    const rows = f.content
      .trimEnd()
      .split("\r\n")
      .slice(1)
      .map((l) => l.split(","));
    expect(rows.length).toBeGreaterThan(0);
    const minor = (s: string | undefined) => (s ? Math.round(Number(s) * 100) : 0);
    for (const cur of new Set(rows.map((r) => r[6]))) {
      const mine = rows.filter((r) => r[6] === cur);
      expect(mine.reduce((s, r) => s + minor(r[4]), 0)).toBe(
        mine.reduce((s, r) => s + minor(r[5]), 0),
      );
    }
  });

  it("pages through the ledger in (at, id) order without gaps or repeats", async () => {
    const from = "2026-01-01T00:00:00Z";
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const all = (await commerce.ledgerTransactions({ from, to }, { authData: W.owner }))
      .transactions;
    expect(all.length).toBeGreaterThan(2);
    const paged: string[] = [];
    let last: (typeof all)[number] | undefined;
    for (;;) {
      const page = (
        await commerce.ledgerTransactions(
          { from, to, limit: 2, afterAt: last?.at ?? null, afterId: last?.id ?? null },
          { authData: W.owner },
        )
      ).transactions;
      paged.push(...page.map((t) => t.id));
      last = page.at(-1);
      if (page.length < 2) break;
    }
    expect(paged).toEqual(all.map((t) => t.id));
  });

  it("needs reports.finance / finance.manage and a valid period", async () => {
    await expect(
      finance.exportLedgerJournal({ from: "2026-02-01", to: "2026-01-01" }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      finance.exportLedgerJournal({ from: "2026-01-01", to: "2026-02-01" }, { authData: W.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("budgets (row 2.60b)", () => {
  it("one cell per branch × category × month; an over-budget category shows in the overview", async () => {
    const month = today().slice(0, 7);
    const first = await finance.saveBudget(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat,
        period: month,
        amountMinor: 500_00,
      },
      { authData: W.finance },
    );
    // Saving the same cell edits it; 1 minor unit is below any spend booked to it above.
    const edited = await finance.saveBudget(
      {
        idempotencyKey: idem(),
        branchScopeId: W.dubai.id,
        categoryId: cat,
        period: month,
        amountMinor: 1,
      },
      { authData: W.finance },
    );
    expect(edited.id).toBe(first.id);
    expect(edited).toMatchObject({ account: "expense:pitch_hire", period: month, amountMinor: 1 });
    const list = await finance.budgets({ period: month }, { authData: W.owner });
    expect(list.items.filter((b) => b.id === first.id)).toHaveLength(1);

    const from = `${month}-01`;
    const to = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const o = await finance.financeOverview({ from, to }, { authData: W.owner });
    const line = o.budgets.find((b) => b.account === "expense:pitch_hire")!;
    expect(line.budgetMinor).toBe(1);
    expect(line.actualMinor).toBe(
      o.report.expensesByCategory.find((c) => c.account === "expense:pitch_hire")?.amountMinor ?? 0,
    );
    expect(line.over).toBe(line.actualMinor > 1);
    // Another branch's view does not carry Dubai's budget.
    const riyadh = await finance.financeOverview(
      { from, to, branchId: W.riyadh.id },
      { authData: W.owner },
    );
    expect(riyadh.budgets.some((b) => b.account === "expense:pitch_hire")).toBe(false);
  });

  it("needs expenses.manage, a month and a non-negative amount", async () => {
    const base = { branchScopeId: W.dubai.id, categoryId: cat, period: "2026-10", amountMinor: 1 };
    await expect(
      finance.saveBudget({ idempotencyKey: idem(), ...base }, { authData: W.frontDesk }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      finance.saveBudget(
        { idempotencyKey: idem(), ...base, period: "2026-13" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      finance.saveBudget(
        { idempotencyKey: idem(), ...base, amountMinor: -1 },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("finance overview (financeOverview)", () => {
  it("P&L per branch id with names, ledger health, payables and the expense queue", async () => {
    const from = "2026-01-01";
    const to = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const o = await finance.financeOverview({ from, to }, { authData: W.owner });
    const pnl = await finance.pnl({ from, to, currency: "AED" }, { authData: W.owner });
    expect(o.report.total).toEqual(pnl.total);
    expect(o.report.currency).toBe("AED");
    // cost-centre paths are attributed to their branch id, which has a name
    const dubai = o.report.branches.find((b) => b.branchId === W.dubai.id);
    expect(dubai?.expensesMinor).toBeGreaterThan(0);
    expect(o.branchNames[W.dubai.id]).toBe("Dubai Marina");
    expect(o.ledgerBalanced).toBe(true);
    expect(o.transactions).toBeGreaterThan(0);
    expect(o.payables.currency).toBe("AED");
    expect(o.pendingApproval + o.awaitingPayment).toBeGreaterThanOrEqual(0);
    const only = await finance.financeOverview(
      { from, to, branchId: W.riyadh.id },
      { authData: W.owner },
    );
    expect(only.report.branches.every((b) => b.branchId === W.riyadh.id)).toBe(true);
  });

  it("needs finance.manage and a valid period", async () => {
    await expect(
      finance.financeOverview({ from: "2026-02-01", to: "2026-01-01" }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      finance.financeOverview({ from: "2026-01-01", to: "2026-02-01" }, { authData: W.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("the durable idempotency row is per caller (C-37, review M3)", () => {
  const save = (key: string, who: AuthData) =>
    finance.saveCategory(
      { idempotencyKey: key, code: "shared_key_cat", name: "Shared key", vatReclaimable: true },
      { authData: who },
    );

  it("the same caller replays; another member with the same key and body is refused and learns nothing", async () => {
    const key = idem();
    const first = await save(key, W.owner);
    expect((await save(key, W.owner)).id).toBe(first.id);
    const refused = await save(key, W.admin).then(
      () => null,
      (e: { code?: string }) => e,
    );
    expect(refused?.code).toBe("failed_precondition");
    expect(JSON.stringify(refused)).not.toContain(first.id);
  });

  it("the wearable-cost subscription (a system caller) replays its own redelivery", async () => {
    const { onWearableCost } = await import("../listeners/subscriptions.listener");
    const msg = {
      version: 1,
      tenantId: W.tenantId,
      eptsRequestId: `epts-${idem()}`,
      provider: "footbar",
      units: 1,
      tier: "standard",
      amountMinor: 500,
      currency: "AED",
    } as never;
    await onWearableCost(msg);
    await expect(onWearableCost(msg)).resolves.toBeUndefined();
  });
});
