import { beforeAll, describe, expect, it } from "vitest";
import { commerce, config } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, idem } from "../../../../lib/testing";
import { makeWorld, type World } from "./test-world";

/*
 * ACA-1996 (console finance.spec:10): the refund the demo world queues is a staff refund of an
 * INVOICE paid by bank transfer, to the wallet, over the academy's approval threshold
 * (demo-world-money.ts `seedTransferAndRefund`). The console's approve step depends on exactly
 * this server answer: pending for the requester (who "Can't decide"), approvable by another
 * person with invoices.refund, then processed with a credit note and the approver's name. The
 * order-based path is in commerce.test.ts; this one is the invoice-based, wallet-bound path.
 */

const as = (authData: AuthData) => ({ authData });
const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

describe("a staff refund of a transfer-paid invoice over the threshold", () => {
  let w: World;
  let invoice: { id: string; total: number };

  beforeAll(async () => {
    w = await makeWorld("refthr");
    // Orders and refunds are a module of their own (ACA-2235): switch it on for this academy.
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: w.tenantId,
        key: "payments",
        value: true,
        reason: "refund threshold test",
      },
      { authData: operator },
    );
    const plan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Threshold squad",
        cadence: "monthly",
        priceMinor: 45_000,
        currency: "AED",
        teamId: null,
        description: "Threshold squad",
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
        planName: "Threshold squad",
        priceMinor: 45_000,
        cadence: "monthly",
        startsOn: new Date().toISOString().slice(0, 10),
        sourceKey: `thr-${idem()}`,
      },
      as(w.owner),
    );
    const inv = await commerce.issueOneOffInvoice(
      {
        idempotencyKey: idem(),
        athleteId: w.athleteId,
        description: "Dubai Cup tournament entry + team travel",
        amountMinor: 120_000,
        dueOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      },
      as(w.finance),
    );
    invoice = { id: inv.id, total: inv.total.amountMinor };
    await commerce.recordInvoicePayment(
      {
        id: inv.id,
        idempotencyKey: idem(),
        method: "transfer",
        amountMinor: inv.total.amountMinor,
        reference: "ENBD TRF 88214",
      },
      as(w.finance),
    );
  });

  it("waits for a second person, who approves it: processed, credit note, decided by them", async () => {
    // AED 600 is over the seeded AED 500 threshold when the settings carry it; set it as the seed does.
    await commerce.updateCommerceSettings(
      {
        idempotencyKey: idem(),
        patch: { refundApprovalThreshold: { amountMinor: 50_000, currency: "AED" } },
      },
      as(w.owner),
    );
    const req = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        invoiceId: invoice.id,
        amountMinor: 60_000,
        destination: "wallet",
        reason: "session_cancelled",
        note: "Travel leg cancelled by the organiser — refund the travel share.",
      },
      as(w.finance),
    );
    expect(req.status).toBe("pending_approval");

    // The requester sees it waiting and cannot decide it (the row says "Can't decide").
    const mine = (await commerce.adminRefunds({}, as(w.finance))).refunds.find(
      (r) => r.id === req.id,
    );
    expect(mine).toMatchObject({ status: "pending_approval", amount: { amountMinor: 60_000 } });
    expect(mine?.can.decide).toBe(false);
    expect(mine?.can.blocker).toMatch(/Someone else must approve/);
    const self = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [req.id], approve: true },
      as(w.finance),
    );
    expect(self.failed[0]?.message).toMatch(/Someone else must approve/);

    // Another approver sees "You can decide" and approves.
    const theirs = (await commerce.adminRefunds({}, as(w.owner))).refunds.find(
      (r) => r.id === req.id,
    );
    expect(theirs?.can.decide).toBe(true);
    const done = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [req.id], approve: true },
      as(w.owner),
    );
    expect(done.ok).toEqual([req.id]);

    const after = (await commerce.adminRefunds({}, as(w.owner))).refunds.find(
      (r) => r.id === req.id,
    );
    expect(after).toMatchObject({
      status: "processed",
      destination: "wallet",
      decidedByName: expect.any(String),
    });
    expect(after?.creditNote?.number).toBeTruthy();
  });
});
