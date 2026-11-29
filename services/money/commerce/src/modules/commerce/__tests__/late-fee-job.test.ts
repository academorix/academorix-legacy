import { newPublicId } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { runLateFeesFor } from "../services/late-fee";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Settings audit 2026-10-18, slice 3: the daily job charges ONE late fee per overdue invoice
 * after the grace period, as a new invoice to the same payer (normal issue path: number,
 * ledger, notification); the overdue invoice is unchanged and the fee invoice is never fined.
 */

let W: World;
let planId: string;

const put = (key: string, value: unknown) =>
  settings.putValue({ idempotencyKey: idem(), scope: "tenant", key, value }, { authData: W.owner });

const plus = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const invoices = async () => (await commerce.adminInvoices({}, { authData: W.finance })).invoices;

beforeAll(async () => {
  W = await makeWorld("lfee");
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

describe("late fee job", () => {
  it("off by default: an overdue invoice is not fined", async () => {
    expect(await runLateFeesFor(W.tenantId, "2099-01-01")).toBe(0);
  });

  it("charges one fixed fee after grace, as a new invoice, once", async () => {
    await put("invoicing.lateFee.mode", "fixed");
    await put("invoicing.lateFee.amountMinor", 2_500);
    await put("invoicing.lateFee.graceDays", 3);
    const m = await commerce.startMembership(
      {
        athleteId: newPublicId("athlete"),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        planId,
        planName: "Monthly squad",
        priceMinor: 45_000,
        cadence: "monthly",
        startsOn: new Date().toISOString().slice(0, 10),
        sourceKey: `lfee-${randomBytes(6).toString("hex")}`,
      },
      { authData: W.owner },
    );
    const inv = (await invoices()).find((i) => i.membershipId === m.id)!;

    expect(await runLateFeesFor(W.tenantId, plus(inv.dueOn, 3))).toBe(0); // last grace day
    expect(await runLateFeesFor(W.tenantId, plus(inv.dueOn, 4))).toBe(1);
    // Later days (fee invoice now overdue too) charge nothing more.
    expect(await runLateFeesFor(W.tenantId, plus(inv.dueOn, 40))).toBe(0);

    const all = await invoices();
    const fees = all.filter((i) => i.lines[0]?.description === `Late fee · invoice ${inv.number}`);
    expect(fees).toHaveLength(1);
    const fee = fees[0]!;
    expect(fee.id).not.toBe(inv.id);
    expect(fee.number).not.toBe(inv.number);
    expect(fee.payerUserId).toBe(inv.payerUserId);
    expect(fee.lines[0]!.unit.amountMinor).toBe(2_500);
    expect(fee.amountDue.amountMinor).toBe(fee.total.amountMinor);
    const original = all.find((i) => i.id === inv.id)!;
    expect(original.total).toEqual(inv.total);
    expect(original.number).toBe(inv.number);
  });
});
