import { deliveredSessions, monthPeriod } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-28T13:00:00Z");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );

/** Several signed-in clients over ONE world (the fixture is per client, so share it by signing in and out). */
async function setup() {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  const as = async (email: string) => {
    await c.signIn({ email });
    return c;
  };
  return { c, as };
}

describe("finance ops — ledger", () => {
  it("seeded expenses and last month's payroll post balanced transactions; the whole ledger nets to zero", async () => {
    const { as } = await setup();
    const reem = await as("reem@elite.academy");
    const o = await reem.financeOverview({ from: "2026-07-01", to: "2026-09-30" });
    expect(o.ledgerBalanced).toBe(true);
    expect(o.report.total.expensesMinor).toBeGreaterThan(0);
    expect(o.report.total.payrollMinor).toBeGreaterThan(0);
    expect(o.report.total.revenueMinor).toBeGreaterThan(0);
    const t = o.report.total;
    expect(t.netMinor).toBe(t.revenueMinor - t.refundsMinor - t.expensesMinor - t.payrollMinor);
    // Every branch row and month adds back up to the total.
    expect(o.report.branches.reduce((s, b) => s + b.netMinor, 0)).toBe(t.netMinor);
    expect(o.report.months.reduce((s, b) => s + b.netMinor, 0)).toBe(t.netMinor);
    expect(o.branchNames.scp_marina).toBe("Marina Aquatics Centre");
    // Last month's payroll is paid: nothing left in wages payable.
    expect(o.wagesPayable.amountMinor).toBe(0);
    expect(o.payables.amountMinor).toBeGreaterThan(0); // approved-not-paid expenses
  });

  it("the P&L can be narrowed to one branch", async () => {
    const { as } = await setup();
    const reem = await as("reem@elite.academy");
    const all = await reem.financeOverview({ from: "2026-07-01", to: "2026-09-30" });
    const marina = await reem.financeOverview({
      from: "2026-07-01",
      to: "2026-09-30",
      branchId: "scp_marina",
    });
    const row = all.report.branches.find((b) => b.branchId === "scp_marina")!;
    expect(marina.report.total.netMinor).toBe(row.netMinor);
  });
});

describe("finance ops — expenses", () => {
  it("submit → approve (someone else) → pay, posting expense / input VAT / payable then bank", async () => {
    const { as } = await setup();
    const farah = await as("farah@elite.academy");
    const setupInfo = await farah.financeSetup();
    expect(setupInfo.can).toMatchObject({
      submit: true,
      approve: true,
      approveLarge: false,
      approvePayroll: false,
    });
    const k = key();
    const e = await farah.submitExpense({
      idempotencyKey: k,
      branchScopeId: "scp_marina",
      categoryId: "exc_equipment",
      payee: { kind: "vendor", vendorId: "ven_decathlon" },
      description: "Kickboards and pull buoys",
      incurredOn: "2026-09-25",
      totalMinor: 210_000,
      vatRateBps: 500,
      receipt: {
        fileId: "fil_x",
        name: "decathlon.pdf",
        contentType: "application/pdf",
        sizeBytes: 1,
      },
    });
    expect(e).toMatchObject({ status: "submitted", vatReclaimable: true });
    expect(e.net.amountMinor + e.vat.amountMinor).toBe(210_000);
    expect(e.vat.amountMinor).toBe(10_000);
    // Replay returns the same expense.
    const again = await farah.submitExpense({
      ...e,
      idempotencyKey: k,
      branchScopeId: "scp_marina",
      categoryId: "exc_equipment",
      payee: { kind: "vendor", vendorId: "ven_decathlon" },
      totalMinor: 210_000,
      vatRateBps: 500,
    });
    expect(again.id).toBe(e.id);
    expect(e.can.blocker).toMatch(/someone else/);
    const self = await farah.decideExpenses({
      idempotencyKey: key(),
      expenseIds: [e.id],
      approve: true,
    });
    expect(self.failed[0]?.message).toMatch(/someone else/);

    const reem = await as("reem@elite.academy");
    const before = await reem.financeOverview({ from: "2026-09-01", to: "2026-09-30" });
    const ok = await reem.decideExpenses({
      idempotencyKey: key(),
      expenseIds: [e.id],
      approve: true,
    });
    expect(ok.ok).toEqual([e.id]);
    const after = await reem.financeOverview({ from: "2026-09-01", to: "2026-09-30" });
    expect(after.report.total.expensesMinor - before.report.total.expensesMinor).toBe(200_000);
    expect(after.vatInput.amountMinor - before.vatInput.amountMinor).toBe(10_000);
    expect(after.payables.amountMinor - before.payables.amountMinor).toBe(210_000);
    expect(after.ledgerBalanced).toBe(true);

    await as("farah@elite.academy");
    const paid = await farah.payExpenses({ idempotencyKey: key(), expenseIds: [e.id] });
    expect(paid.ok).toEqual([e.id]);
    const end = await (
      await as("reem@elite.academy")
    ).financeOverview({ from: "2026-09-01", to: "2026-09-30" });
    expect(end.payables.amountMinor).toBe(before.payables.amountMinor);
    expect(end.ledgerBalanced).toBe(true);
    const row = (await reem.adminExpenses({ status: "paid" })).find((x) => x.id === e.id);
    expect(row?.status).toBe("paid");
  });

  it("over the threshold only an owner or admin approves; a rejection needs a note", async () => {
    const { as } = await setup();
    const farah = await as("farah@elite.academy");
    const big = (await farah.adminExpenses({ status: "submitted" })).find(
      (x) => x.description === "Lifeguard recertification",
    );
    expect(big).toMatchObject({ overThreshold: false, can: { decide: true } }); // 1,890 AED — finance can approve
    const campaign = (await farah.adminExpenses({ status: "submitted" })).find(
      (x) => x.description === "Autumn trials campaign",
    )!;
    // Farah submitted the campaign herself, and it's over the threshold anyway.
    expect(campaign.overThreshold).toBe(true);
    const hessa = await as("hessa@elite.academy");
    const bigOne = await hessa.submitExpense({
      idempotencyKey: key(),
      branchScopeId: "scp_downtown",
      categoryId: "exc_maintenance",
      payee: { kind: "vendor", vendorId: "ven_decathlon" },
      description: "Goal frames replacement",
      incurredOn: "2026-09-27",
      totalMinor: 900_000,
      vatRateBps: 500,
      receipt: { fileId: "fil_goal", name: "quote.pdf", contentType: null, sizeBytes: null },
    });
    await as("farah@elite.academy");
    const r1 = await farah.decideExpenses({
      idempotencyKey: key(),
      expenseIds: [bigOne.id],
      approve: true,
    });
    expect(r1.failed[0]?.message).toMatch(/threshold/);
    expect(
      await code(
        farah.decideExpenses({ idempotencyKey: key(), expenseIds: [bigOne.id], approve: false }),
      ),
    ).toBe("invalid_argument");
    const reem = await as("reem@elite.academy");
    expect(
      (await reem.decideExpenses({ idempotencyKey: key(), expenseIds: [bigOne.id], approve: true }))
        .ok,
    ).toEqual([bigOne.id]);
  });

  it("staff can't approve their own reimbursement; the front desk submits but only sees its own claims", async () => {
    const { as } = await setup();
    const hessa = await as("hessa@elite.academy");
    const claim = await hessa.submitExpense({
      idempotencyKey: key(),
      branchScopeId: "scp_marina",
      categoryId: "exc_transport",
      payee: { kind: "staff", staffId: "stf_farah" },
      description: "Taxi to the bank",
      incurredOn: "2026-09-26",
      totalMinor: 6_300,
      vatRateBps: 500,
      receipt: null,
    });
    expect(claim.vatReclaimable).toBe(false); // no tax invoice attached
    const mine = await hessa.adminExpenses();
    expect(mine.every((x) => x.submittedByName === "Hessa Al Suwaidi")).toBe(true);
    expect(
      await code(
        hessa.decideExpenses({ idempotencyKey: key(), expenseIds: [claim.id], approve: true }),
      ),
    ).toBe("permission_denied");
    expect(await code(hessa.payRuns())).toBe("permission_denied");
    expect(await code(hessa.financeOverview({ from: "2026-09-01", to: "2026-09-30" }))).toBe(
      "permission_denied",
    );

    const farah = await as("farah@elite.academy");
    const r = await farah.decideExpenses({
      idempotencyKey: key(),
      expenseIds: [claim.id],
      approve: true,
    });
    expect(r.failed[0]?.message).toMatch(/own reimbursement/);
  });

  it("validates drafts with field details", async () => {
    const { as } = await setup();
    const farah = await as("farah@elite.academy");
    const err = await farah
      .submitExpense({
        idempotencyKey: key(),
        branchScopeId: "scp_marina",
        categoryId: "exc_rent",
        payee: { kind: "vendor", vendorId: "ven_marina_towers" },
        description: "x",
        incurredOn: "2026-10-05",
        totalMinor: 50_000,
        vatRateBps: 500,
        receipt: null,
      })
      .catch((e: unknown) => e);
    expect(isApiError(err, "invalid_argument")).toBe(true);
    const fields = (err as { details: { field: string }[] }).details.map((d) => d.field).sort();
    expect(fields).toEqual(["description", "incurredOn", "receipt"]);
  });

  it("recurring templates raise every due month (the seed has three months of rent)", async () => {
    const { as } = await setup();
    const reem = await as("reem@elite.academy");
    const rent = (await reem.adminExpenses()).filter((x) => x.recurringId === "rex_rent_marina");
    expect(rent.map((x) => x.incurredOn).sort()).toEqual([
      "2026-07-01",
      "2026-08-01",
      "2026-09-01",
    ]);
    expect(rent.filter((x) => x.status === "paid")).toHaveLength(2);
    const templates = await reem.recurringExpenses();
    expect(templates.find((t) => t.id === "rex_rent_marina")?.nextOn).toBe("2026-10-01");
  });
});

describe("finance ops — payroll", () => {
  it("computes per-session pay from delivered sessions and commission from private sessions", async () => {
    const { c, as } = await setup();
    const farah = await as("farah@elite.academy");
    const preview = await farah.payrollPreview({ month: "2026-09" });
    const daniel = preview.find((s) => s.staff.id === "stf_daniel")!;
    const w = c.world;
    const { delivered } = deliveredSessions({
      staffId: "stf_daniel",
      period: monthPeriod("2026-09"),
      now: NOW.toISOString(),
      events: w.events,
      assignments: w.assignments,
      attendance: (id) => w.attendance.get(id),
    });
    expect(delivered.length).toBeGreaterThan(0);
    const paidSessions = daniel.lines.filter((l) => l.kind === "sessions" || l.kind === "matches");
    expect(paidSessions.reduce((s, l) => s + (l.quantity ?? 0), 0)).toBe(delivered.length);
    const refs = new Set(paidSessions.flatMap((l) => l.refs));
    expect([...refs].sort()).toEqual(delivered.map((d) => d.eventId).sort());
    // 20% of three 300 AED private sessions in September.
    expect(daniel.lines.find((l) => l.kind === "commission")).toMatchObject({
      quantity: 3,
      amountMinor: 18_000,
    });
    expect(daniel.gross.amountMinor).toBe(
      daniel.lines.reduce((s, l) => s + Math.max(0, l.amountMinor), 0),
    );
    // Salaried staff get their month.
    expect(preview.find((s) => s.staff.id === "stf_hessa")?.fixed.amountMinor).toBe(550_000);
  });

  it("draft → adjust → four-eyes approve → export (CSV / WPS) → paid; accrual and payment net to zero", async () => {
    const { as } = await setup();
    const farah = await as("farah@elite.academy");
    let run = await farah.preparePayRun({ idempotencyKey: key(), month: "2026-09" });
    expect(run.status).toBe("draft");
    const hessaSlip = run.payslips.find((s) => s.staff.id === "stf_hessa")!;
    run = await farah.addPayAdjustment({
      idempotencyKey: key(),
      runId: run.id,
      staffId: "stf_hessa",
      kind: "bonus",
      label: "Open day overtime",
      amountMinor: 50_000,
    });
    run = await farah.addPayAdjustment({
      idempotencyKey: key(),
      runId: run.id,
      staffId: "stf_hessa",
      kind: "advance_recovery",
      label: "Salary advance",
      amountMinor: 20_000,
    });
    const adj = run.payslips.find((s) => s.staff.id === "stf_hessa")!;
    expect(adj.net.amountMinor).toBe(hessaSlip.net.amountMinor + 30_000);
    expect(adj.deductions.amountMinor).toBe(20_000);
    expect(run.can.approve).toBe(false);
    expect(await code(farah.approvePayRun({ idempotencyKey: key(), runId: run.id }))).toBe(
      "permission_denied",
    );
    expect(
      await code(farah.exportPayRun({ idempotencyKey: key(), runId: run.id, format: "bank_csv" })),
    ).toBe("failed_precondition");

    const reem = await as("reem@elite.academy");
    const before = await reem.financeOverview({ from: "2026-09-01", to: "2026-09-30" });
    run = await reem.approvePayRun({ idempotencyKey: key(), runId: run.id });
    expect(run.status).toBe("approved");
    const mid = await reem.financeOverview({ from: "2026-09-01", to: "2026-09-30" });
    expect(mid.report.total.payrollMinor - before.report.total.payrollMinor).toBe(
      run.gross.amountMinor,
    );
    expect(mid.wagesPayable.amountMinor).toBe(run.net.amountMinor);
    expect(mid.ledgerBalanced).toBe(true);

    await as("farah@elite.academy");
    // Daniel has no MOL number yet → the WPS file isn't ready; the bank CSV is.
    expect(run.wpsProblems.join()).toMatch(/Daniel Costa: MOL personal number/);
    expect(
      await code(farah.exportPayRun({ idempotencyKey: key(), runId: run.id, format: "wps_sif" })),
    ).toBe("failed_precondition");
    const csv = await farah.exportPayRun({
      idempotencyKey: key(),
      runId: run.id,
      format: "bank_csv",
    });
    expect(csv.content.split("\r\n")[0]).toBe(
      "Beneficiary name,IBAN,Bank,Amount,Currency,Reference",
    );
    expect(csv.content).toMatch(/^Hessa Al Suwaidi,AE\d{21},Emirates NBD,\d+\.\d{2},AED,/m);

    // Adding the MOL number keeps the stored bank details (the client never resends them).
    const profile = (await farah.payProfiles()).find((p) => p.staff.id === "stf_daniel")!;
    const saved = await farah.savePayProfile({
      idempotencyKey: key(),
      id: profile.id,
      staffId: "stf_daniel",
      branchScopeId: profile.branch.id as `scp_${string}`,
      startsOn: profile.startsOn,
      endsOn: profile.endsOn,
      salaryMonthlyMinor: profile.salaryMonthly.amountMinor,
      allowances: profile.allowances,
      perSessionMinor: profile.perSession.amountMinor,
      perMatchMinor: profile.perMatch?.amountMinor ?? null,
      assistantRateBps: profile.assistantRateBps,
      commissionBps: profile.commissionBps,
      wpsPersonId: "10020030040137",
    });
    expect(saved.bank?.ibanMasked).toBe(profile.bank?.ibanMasked);
    expect(saved.wpsPersonIdMasked).toBe("•••• 0137");
    const sif = await farah.exportPayRun({
      idempotencyKey: key(),
      runId: run.id,
      format: "wps_sif",
    });
    const lines = sif.content.trim().split("\r\n");
    expect(lines.at(-1)).toMatch(
      /^SCR,1000234567890,302620122,2026-09-28,1300,092026,\d+,\d+\.\d{2},AED,PR-2026-09$/,
    );
    expect(lines.slice(0, -1).every((l) => l.startsWith("EDR,"))).toBe(true);

    run = await farah.markPayRunPaid({ idempotencyKey: key(), runId: run.id });
    expect(run.status).toBe("paid");
    const end = await (
      await as("reem@elite.academy")
    ).financeOverview({ from: "2026-09-01", to: "2026-09-30" });
    expect(end.wagesPayable.amountMinor).toBe(0);
    expect(end.ledgerBalanced).toBe(true);
    expect(await code(reem.preparePayRun({ idempotencyKey: key(), month: "2026-09" }))).toBe(
      "failed_precondition",
    );
  });

  it("never returns full bank details outside an export", async () => {
    const { as } = await setup();
    const farah = await as("farah@elite.academy");
    const profiles = await farah.payProfiles();
    const run = await farah.payRun((await farah.payRuns())[0]!.id);
    const json = JSON.stringify([profiles, run, await farah.payrollPreview({ month: "2026-09" })]);
    expect(json).not.toMatch(/AE\d{21}/);
    expect(json).not.toMatch(/100200300400\d\d/);
    expect(profiles.every((p) => !p.bank || /^AE\d\d •••• \d{4}$/.test(p.bank.ibanMasked))).toBe(
      true,
    );
    expect(await code(farah.preparePayRun({ idempotencyKey: key(), month: "2026-11" }))).toBe(
      "invalid_argument",
    );
  });
});
