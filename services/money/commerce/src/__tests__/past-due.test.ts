import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { authAs, grant, idem } from "../../../../lib/testing";
import { InvoiceRow, MembershipRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * Ported from packages/academorix/api/src/fixtures/client.test.ts (billing, D5: one payer per membership):
 * paying the overdue invoice clears past_due and stamps paidOn; pause / resume is the payer's,
 * and a second pause is refused.
 */

let W: World;
let planId: string;

async function membership(athleteId: string) {
  const m = await commerce.startMembership(
    {
      athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      sourceKey: `pdue-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  const inv = await commerce.adminInvoices({}, { authData: W.finance });
  return { id: m.id, invoiceId: inv.invoices.find((i) => i.membershipId === m.id)!.id };
}

beforeAll(async () => {
  W = await makeWorld("pdue");
  planId = (
    await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Monthly squad",
        cadence: "monthly",
        priceMinor: 45_000,
        currency: "AED",
        teamId: null,
        description: "Monthly squad",
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("billing (one payer per membership)", () => {
  it("paying the overdue invoice clears past_due and stamps paidOn", async () => {
    const m = await membership(W.athleteId);
    // Dunning would have done this: the invoice is overdue and the membership past_due.
    await withTenant(await getOrm(), W.owner, async (em) => {
      const inv = await em.findOneOrFail(InvoiceRow, {
        id: toPublicId("invoice", fromPublicId("invoice", m.invoiceId)),
      });
      inv.status = "overdue";
      const row = await em.findOneOrFail(MembershipRow, {
        id: toPublicId("membership", fromPublicId("membership", m.id)),
      });
      row.status = "past_due";
      await em.flush();
    });
    const due = (await commerce.familyInvoice({ id: m.invoiceId }, { authData: W.family }))
      .amountDue.amountMinor;
    const paid = await commerce.recordInvoicePayment(
      {
        id: m.invoiceId,
        idempotencyKey: idem(),
        method: "transfer",
        amountMinor: due,
        reference: "TRX-PD",
      },
      { authData: W.finance },
    );
    expect(paid.status).toBe("paid");
    expect(paid.amountDue.amountMinor).toBe(0);
    expect(paid.paidOn).not.toBeNull();
    const home = await commerce.familyBilling({ authData: W.family });
    expect(home.memberships.find((x) => x.id === m.id)!.status).toBe("active");
  });

  // Spec 058 E.40: dunning suspension pauses without `pausedAt`; paying reinstates it. A pause the
  // family chose (pausedAt set) is theirs to resume, so paying leaves it paused.
  it.each([
    { label: "dunning suspension", pausedAt: null, after: "active" },
    { label: "family pause", pausedAt: new Date(), after: "paused" },
  ])("paying the overdue invoice after a $label → $after", async ({ pausedAt, after }) => {
    const m = await membership(W.athleteId);
    await withTenant(await getOrm(), W.owner, async (em) => {
      const inv = await em.findOneOrFail(InvoiceRow, {
        id: toPublicId("invoice", fromPublicId("invoice", m.invoiceId)),
      });
      inv.status = "overdue";
      const row = await em.findOneOrFail(MembershipRow, {
        id: toPublicId("membership", fromPublicId("membership", m.id)),
      });
      row.status = "paused";
      row.pausedAt = pausedAt;
      await em.flush();
    });
    const due = (await commerce.familyInvoice({ id: m.invoiceId }, { authData: W.family }))
      .amountDue.amountMinor;
    await commerce.recordInvoicePayment(
      {
        id: m.invoiceId,
        idempotencyKey: idem(),
        method: "transfer",
        amountMinor: due,
        reference: "TRX-RS",
      },
      { authData: W.finance },
    );
    const home = await commerce.familyBilling({ authData: W.family });
    expect(home.memberships.find((x) => x.id === m.id)!.status).toBe(after);
  });

  it("the payer pauses and resumes; a second pause is refused; another family can't", async () => {
    const m = await membership(W.athlete2Id);
    const paused = await commerce.payerUpdateMembership(
      { id: m.id, idempotencyKey: idem(), action: "pause" },
      { authData: W.family },
    );
    expect(paused.status).toBe("paused");
    await expect(
      commerce.payerUpdateMembership(
        { id: m.id, idempotencyKey: idem(), action: "pause" },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      commerce.payerUpdateMembership(
        { id: m.id, idempotencyKey: idem(), action: "resume" },
        { authData: W.family2 },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const resumed = await commerce.payerUpdateMembership(
      { id: m.id, idempotencyKey: idem(), action: "resume" },
      { authData: W.family },
    );
    expect(resumed.status).toBe("active");
  });

  // ACA-461: cancel notice / effective and payments.methods, read from the Settings Registry.
  it("enforces the cancel notice, cancels at once when set, and refuses a switched-off method", async () => {
    const put = (key: string, value: unknown) =>
      settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key, value },
        { authData: W.owner },
      );
    const m = await membership(W.athleteId);
    const cancel = () =>
      commerce.payerUpdateMembership(
        { id: m.id, idempotencyKey: idem(), action: "cancel_at_period_end" },
        { authData: W.family },
      );
    await put("memberships.cancel.noticeDays", 365);
    await expect(cancel()).rejects.toMatchObject({ code: "failed_precondition" });
    await put("memberships.cancel.noticeDays", 0);
    await put("memberships.cancel.effective", "immediate");
    const now = await cancel();
    expect(now).toMatchObject({ status: "cancelled", cancelAtPeriodEnd: false });
    await put("memberships.cancel.effective", "periodEnd");

    const other = await membership(W.athlete2Id);
    await put("payments.methods", ["card"]);
    const pay = (method: "transfer" | "cash") =>
      commerce.recordInvoicePayment(
        { id: other.invoiceId, idempotencyKey: idem(), method, amountMinor: 100, reference: "TRX" },
        { authData: W.finance },
      );
    await expect(pay("transfer")).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(pay("cash")).rejects.toMatchObject({ code: "failed_precondition" });
    await put("payments.methods", ["card", "bankTransfer"]);
    expect((await pay("transfer")).amountDue.amountMinor).toBeGreaterThan(0);
  });

  // Ported from console-pages.test.ts ("memberships … coaches refused").
  it("coaches can't open the memberships board", async () => {
    const coach = authAs({ tenantID: W.tenantId, grants: [grant("coach", W.dubai.path)] });
    await expect(commerce.adminMemberships({}, { authData: coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  // Spec 058 E.38: with `memberships.upgrade.effective = immediate` an upgrade applies now.
  it("applies a desk upgrade now, invoicing the rest of the cycle, when the academy says so", async () => {
    const put = (key: string, value: unknown) =>
      settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key, value },
        { authData: W.owner },
      );
    const plus = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Monthly squad plus",
        cadence: "monthly",
        priceMinor: 60_000,
        currency: "AED",
        teamId: null,
        description: "Monthly squad plus",
        active: true,
      },
      { authData: W.owner },
    );
    const m = await membership(W.athleteId);
    await put("memberships.upgrade.effective", "immediate");
    try {
      const row = await commerce.adminUpdateMembership(
        { id: m.id, idempotencyKey: idem(), kind: "change_plan", planId: plus.id },
        { authData: W.admin },
      );
      expect(row.plan.id).toBe(plus.id);
      expect(row.pendingPlan).toBeNull();
      expect(row.membership.price.amountMinor).toBe(60_000);
      const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
      const mine = invoices.filter((i) => i.membershipId === m.id);
      expect(mine).toHaveLength(2); // the first period + the upgrade for the rest of it
      const up = await commerce.familyInvoice(
        { id: mine.find((i) => i.id !== m.invoiceId)!.id },
        { authData: W.family },
      );
      expect(up.lines[0]!.description).toMatch(/^Upgrade to Monthly squad plus/);
      expect(up.lines[0]!.unit.amountMinor).toBeGreaterThan(0);
      expect(up.lines[0]!.unit.amountMinor).toBeLessThanOrEqual(15_000);
      // A downgrade still waits for the next period.
      const down = await commerce.adminUpdateMembership(
        { id: m.id, idempotencyKey: idem(), kind: "change_plan", planId },
        { authData: W.admin },
      );
      expect(down.plan.id).toBe(plus.id);
      expect(down.pendingPlan?.id).toBe(planId);
    } finally {
      await put("memberships.upgrade.effective", "nextPeriod");
    }
  });

  // Ported from console-pages.test.ts ("memberships": a team plan for another team is refused).
  it("refuses a plan change to another team's plan", async () => {
    const m = await membership(W.athleteId);
    const teamPlan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Tennis squad",
        cadence: "monthly",
        priceMinor: 30_000,
        currency: "AED",
        teamId: newPublicId("team"),
        description: "Tennis squad",
        active: true,
      },
      { authData: W.owner },
    );
    await expect(
      commerce.adminUpdateMembership(
        { id: m.id, idempotencyKey: idem(), kind: "change_plan", planId: teamPlan.id },
        { authData: W.frontDesk },
      ),
    ).rejects.toThrow(/is for another team/);
  });
});
