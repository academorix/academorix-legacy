import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { finance, iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../../../commerce/src/__tests__/test-world";
import { expenseViewPaths } from "../functions/claim-payees";

/*
 * MS-3 (ACA-814): `finance.expenses.vendorClaimsNeedView`. Off (the default) keeps the earlier
 * behaviour: any submitter may name a vendor and a branch manager any staff member. On, naming a
 * vendor needs expenses.view on the claim's branch, and a branch manager names only staff who hold
 * a grant inside the branches where they hold expenses.view. The server decides from AuthData and
 * iam; nothing in the request widens it.
 */

let W: World;
let cat: string;
let vendor: string;
let manager: AuthData;
let dubaiStaff: string;
let riyadhStaff: string;
let noLoginStaff: string;

const today = () => new Date().toISOString().slice(0, 10);

/** A small claim (under the receipt threshold, so no upload is needed). */
function claim(by: AuthData, payee: Record<string, unknown>, branchScopeId = W.dubai.id) {
  return finance.submitExpense(
    {
      idempotencyKey: idem(),
      branchScopeId,
      categoryId: cat,
      payee: payee as never,
      description: "Cones and bibs",
      incurredOn: today(),
      totalMinor: 5_000,
      currency: "AED",
      vatRateBps: 500,
      receipt: null,
      taxInvoice: false,
    },
    { authData: by },
  );
}

const setRule = (on: boolean) =>
  finance.updateFinanceSettings(
    { idempotencyKey: idem(), patch: { vendorClaimsNeedView: on } },
    { authData: W.owner },
  );

/** A real member with a role grant on `scopeId`, and their staff record. */
async function staffOn(role: string, scopeId: string, name: string): Promise<string> {
  const userId = newPublicId("user");
  await identity.addMembership({
    userId,
    tenantId: W.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId },
    { authData: W.owner },
  );
  const s = await tenancy.saveStaff(
    { userId, name, title: "Coach", email: `${userId}@example.test` },
    { authData: W.owner },
  );
  return s.staffId;
}

beforeAll(async () => {
  W = await makeWorld("vcl");
  cat = (
    await finance.saveCategory(
      { idempotencyKey: idem(), code: "kit", name: "Kit", vatReclaimable: true },
      { authData: W.owner },
    )
  ).id;
  vendor = (
    await finance.saveVendor(
      { idempotencyKey: idem(), name: "Kit Supplies LLC", taxNumber: null },
      { authData: W.owner },
    )
  ).id;
  manager = authAs({
    tenantID: W.tenantId,
    grants: [grant("branch_manager", W.dubai.path)],
    name: "Bilal Branch",
  });
  dubaiStaff = await staffOn("front_desk", W.dubai.id, "Dana Dubai");
  riyadhStaff = await staffOn("front_desk", W.riyadh.id, "Rami Riyadh");
  noLoginStaff = (
    await tenancy.saveStaff(
      { userId: null, name: "Nadia No-Login", title: "Coach", email: "nadia@example.test" },
      { authData: W.owner },
    )
  ).staffId;
});

describe("finance.expenses.vendorClaimsNeedView (MS-3, ACA-814)", () => {
  it("is off by default and reads back through the finance settings", async () => {
    const s = await finance.financeSettings({ authData: W.owner });
    expect(s.vendorClaimsNeedView).toBe(false);
  });

  it("off: a submitter without expenses.view names a vendor, a branch manager any staff member", async () => {
    await setRule(false);
    const byDesk = await claim(W.frontDesk, { kind: "vendor", vendorId: vendor });
    expect(byDesk.payee).toMatchObject({ kind: "vendor" });
    const byManager = await claim(manager, { kind: "staff", staffId: riyadhStaff });
    expect(byManager.payee).toMatchObject({ kind: "staff", staffId: riyadhStaff });
  });

  it("on: naming a vendor needs expenses.view on the claim's branch", async () => {
    expect((await setRule(true)).vendorClaimsNeedView).toBe(true);
    await expect(claim(W.frontDesk, { kind: "vendor", vendorId: vendor })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // A branch manager holds expenses.view on their branch: the vendor stands there.
    const byManager = await claim(manager, { kind: "vendor", vendorId: vendor });
    expect(byManager.payee).toMatchObject({ kind: "vendor" });
    // Academy-wide finance is not limited.
    const byFinance = await claim(W.finance, { kind: "vendor", vendorId: vendor });
    expect(byFinance.payee).toMatchObject({ kind: "vendor" });
  });

  it("on: a branch manager names only staff in their grants; academy-wide finance names anyone", async () => {
    await setRule(true);
    const inBranch = await claim(manager, { kind: "staff", staffId: dubaiStaff });
    expect(inBranch.payee).toMatchObject({ kind: "staff", staffId: dubaiStaff });
    await expect(claim(manager, { kind: "staff", staffId: riyadhStaff })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // A staff member with no sign-in holds no grant: only an academy-wide holder can name them.
    await expect(claim(manager, { kind: "staff", staffId: noLoginStaff })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // A client-sent user id never stands in for the directory's.
    await expect(
      claim(manager, {
        kind: "staff",
        staffId: riyadhStaff,
        userId: manager.userID,
      }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    for (const staffId of [dubaiStaff, riyadhStaff, noLoginStaff]) {
      const byFinance = await claim(W.finance, { kind: "staff", staffId }, W.riyadh.id);
      expect(byFinance.payee).toMatchObject({ kind: "staff", staffId });
    }
  });

  it("refuses a value that is not on or off", async () => {
    await expect(
      finance.updateFinanceSettings(
        { idempotencyKey: idem(), patch: { vendorClaimsNeedView: "yes" as never } },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await setRule(false);
  });
});

describe("expenseViewPaths", () => {
  it("keeps the outermost nodes where the caller holds expenses.view", () => {
    const a = authAs({
      tenantID: newPublicId("tenant"),
      grants: [
        grant("branch_manager", "t.a"),
        grant("branch_manager", "t.a.b"),
        grant("coach", "t.c"),
      ],
    });
    expect(expenseViewPaths(a)).toEqual(["t.a"]);
  });
});
