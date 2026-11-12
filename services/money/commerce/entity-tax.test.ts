import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, tenancy } from "~encore/clients";

import { idem } from "../../lib/testing";
import { getOrm } from "./orm";
import { makeWorld, type World } from "./test-world";

/*
 * Money audit D-B1 + D-L8: VAT follows the invoicing entity's tax number (the fees-step answer),
 * and an incomplete entity cannot issue. Needs the Encore test environment.
 */

let W: World;
let kit: string;

const branchWithEntity = async (
  name: string,
  entity: { vatNumber: string | null; legalName: string; address: string },
) => {
  const b = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: W.rootScopeId, name },
    { authData: W.owner },
  );
  const e = await tenancy.createBusinessEntity(
    {
      idempotencyKey: idem(),
      country: "AE",
      type: "company",
      crNumber: null,
      ...entity,
    },
    { authData: W.owner },
  );
  await tenancy.updateBusinessEntity(
    { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [b.id] } },
    { authData: W.owner },
  );
  return b;
};

const orderAt = (scopeId: string) =>
  commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );

beforeAll(async () => {
  W = await makeWorld("etax");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Term fee",
        description: "x",
        priceMinor: 50_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("VAT follows the entity's tax number", () => {
  it("a UAE entity without a TRN issues 500.00 as 500.00 with no VAT posting; with a TRN as 525.00", async () => {
    const plain = await branchWithEntity("No TRN branch", {
      legalName: "Plain Academy LLC",
      vatNumber: null,
      address: "Sharjah",
    });
    const a = await orderAt(plain.id);
    expect(a.total.amountMinor).toBe(50_000);
    expect(a.tax.amountMinor).toBe(0);
    expect(a.invoice?.rateBps).toBe(0);
    const vat = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT COUNT(*)::text AS n FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.txn_id
          WHERE e.account = 'vat' AND t.invoice_id = (SELECT id FROM invoices WHERE number = ?)`,
        [a.invoice!.number],
      ),
    );
    expect(vat[0]!.n).toBe("0");
    const b = await orderAt(W.dubai.id); // Dubai Marina: has a TRN
    expect(b.total.amountMinor).toBe(52_500);
    expect(b.tax.amountMinor).toBe(2_500);
  });
});

describe("an incomplete invoicing entity cannot issue", () => {
  it("no address: refused with a stable error naming what is missing", async () => {
    const b = await branchWithEntity("No address branch", {
      legalName: "Addressless LLC",
      vatNumber: null,
      address: "",
    });
    await expect(orderAt(b.id)).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/needs address/),
    });
    // Not just a refusal: staff see an alert saying what is missing (review item 4).
    // (written just after the refusal, not inside the caller's transaction: wait for it)
    let found = false;
    for (let n = 0; n < 30 && !found; n++) {
      const alerts = (await commerce.financeAlerts({ authData: W.finance })).alerts;
      found = alerts.some(
        (x) => x.kind === "issuing_blocked" && x.detail.includes("Addressless LLC"),
      );
      if (!found) await new Promise((r) => setTimeout(r, 200));
    }
    expect(found).toBe(true);
  });
});
