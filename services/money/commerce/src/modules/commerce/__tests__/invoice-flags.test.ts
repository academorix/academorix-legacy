import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { billingPausedFor, canDecideInvoice } from "../functions/invoice-flags";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * ACA-673 (CN-21): the server flags on the console's invoice rows. A walk-in sale is flagged and
 * the desk never lists the walk-in payer's invoices (they are other customers' sales); `canDecide`
 * says whether the caller may void, credit or remind THIS invoice; `billingPaused` says whether new
 * billing is paused at the academy. Tenant, scope and payer come from the session only.
 */

const sale = (w: World, payerUserId: string, description: string) =>
  commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId,
      scopeId: w.dubai.id,
      lines: [{ productId: null, kind: "event", description, unitMinor: 5_000, quantity: 1 }],
      submit: true,
    },
    { authData: w.frontDesk },
  );

describe("invoice flags (CN-21)", () => {
  let A: World;
  let B: World;
  let walkInId: string;
  let walkInInvoice: string;
  let walkInInvoice2: string;
  let familyInvoice: string;

  beforeAll(async () => {
    A = await makeWorld("flg");
    B = await makeWorld("flgb");
    walkInId = (await commerce.walkInPayer({ proposedUserId: null }, { authData: A.frontDesk }))
      .userId;
    // Two walk-in sales to two different people: both sit on the one synthetic walk-in payer.
    walkInInvoice = (await sale(A, walkInId, "Day pass — first visitor")).invoiceId!;
    walkInInvoice2 = (await sale(A, walkInId, "Day pass — second visitor")).invoiceId!;
    familyInvoice = (await sale(A, A.family.userID, "Tournament entry")).invoiceId!;
  });

  it("walkIn: a walk-in sale says so, a family's invoice does not", async () => {
    const all = (await commerce.adminInvoices({}, { authData: A.finance })).invoices;
    const byId = new Map(all.map((r) => [r.id, r]));
    expect(byId.get(walkInInvoice)?.walkIn).toBe(true);
    expect(byId.get(walkInInvoice2)?.walkIn).toBe(true);
    expect(byId.get(familyInvoice)?.walkIn).toBe(false);
    expect(
      (await commerce.adminInvoice({ id: walkInInvoice }, { authData: A.finance })).walkIn,
    ).toBe(true);
  });

  it("walk-in isolation: the desk never lists the walk-in payer's invoices", async () => {
    // The walk-in payer's id sent as the filter answers nothing to the desk.
    const asked = await commerce.adminInvoices(
      { payerUserId: walkInId },
      { authData: A.frontDesk },
    );
    expect(asked.invoices).toEqual([]);
    // A real payer's list holds only that payer's invoices, never a walk-in sale.
    const family = await commerce.adminInvoices(
      { payerUserId: A.family.userID },
      { authData: A.frontDesk },
    );
    expect(family.invoices.map((i) => i.id)).toContain(familyInvoice);
    expect(family.invoices.every((i) => i.payerUserId === A.family.userID && !i.walkIn)).toBe(true);
    // The desk still reads the sale in hand by its own id.
    expect((await commerce.adminInvoice({ id: walkInInvoice }, { authData: A.frontDesk })).id).toBe(
      walkInInvoice,
    );
    // Another academy's desk with A's walk-in payer id answers nothing (tenant from the session).
    expect(
      (await commerce.adminInvoices({ payerUserId: walkInId }, { authData: B.frontDesk })).invoices,
    ).toEqual([]);
    // The walk-in payer is never offered as a payer to pick.
    expect(
      (await commerce.adminPayers({ q: "" }, { authData: A.frontDesk })).payers.map(
        (p) => p.userId,
      ),
    ).not.toContain(walkInId);
  });

  it("walk-in isolation: finance still sees every walk-in sale, flagged", async () => {
    const rows = (await commerce.adminInvoices({ payerUserId: walkInId }, { authData: A.finance }))
      .invoices;
    expect(rows.map((r) => r.id).sort()).toEqual([walkInInvoice, walkInInvoice2].sort());
    expect(rows.every((r) => r.walkIn)).toBe(true);
  });

  it("canDecide: a manager may decide, the desk may not", async () => {
    for (const manager of [A.finance, A.owner, A.admin]) {
      const row = await commerce.adminInvoice({ id: familyInvoice }, { authData: manager });
      expect(row.canDecide).toBe(true);
      const list = (await commerce.adminInvoices({}, { authData: manager })).invoices;
      expect(list.length).toBeGreaterThan(0);
      expect(list.every((r) => r.canDecide)).toBe(true);
    }
    // The desk records a payment but never voids, credits or reminds.
    expect(
      (await commerce.adminInvoice({ id: familyInvoice }, { authData: A.frontDesk })).canDecide,
    ).toBe(false);
    const desk = await commerce.adminInvoices(
      { payerUserId: A.family.userID },
      { authData: A.frontDesk },
    );
    expect(desk.invoices.every((r) => !r.canDecide)).toBe(true);
    // A branch manager takes desk payments too, and does not decide either.
    const bm = authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", A.dubai.path)] });
    expect((await commerce.adminInvoice({ id: familyInvoice }, { authData: bm })).canDecide).toBe(
      false,
    );
  });

  it("canDecide: finance at another branch cannot even read the invoice", async () => {
    const riyadh = authAs({ tenantID: A.tenantId, grants: [grant("finance", A.riyadh.path)] });
    await expect(
      commerce.adminInvoice({ id: familyInvoice }, { authData: riyadh }),
    ).rejects.toMatchObject({ code: "not_found" });
    const dubai = authAs({ tenantID: A.tenantId, grants: [grant("finance", A.dubai.path)] });
    expect(
      (await commerce.adminInvoice({ id: familyInvoice }, { authData: dubai })).canDecide,
    ).toBe(true);
  });

  it("scope: finance at one branch plus another grant at a second never opens the second", async () => {
    // Finance at Riyadh and a coach at Dubai: the Dubai sales are neither listed nor readable.
    const mixedCoach = authAs({
      tenantID: A.tenantId,
      grants: [grant("finance", A.riyadh.path), grant("coach", A.dubai.path)],
    });
    const listed = (await commerce.adminInvoices({}, { authData: mixedCoach })).invoices;
    expect(listed.map((r) => r.id)).not.toContain(familyInvoice);
    expect(listed.map((r) => r.id)).not.toContain(walkInInvoice);
    const byPayer = await commerce.adminInvoices(
      { payerUserId: walkInId },
      { authData: mixedCoach },
    );
    expect(byPayer.invoices).toEqual([]);
    await expect(
      commerce.adminInvoice({ id: familyInvoice }, { authData: mixedCoach }),
    ).rejects.toMatchObject({ code: "not_found" });

    // Finance at Riyadh and the desk at Dubai: the desk reach at Dubai only (one real payer,
    // never the walk-in payer, never a decision).
    const mixedDesk = authAs({
      tenantID: A.tenantId,
      grants: [grant("finance", A.riyadh.path), grant("front_desk", A.dubai.path)],
    });
    expect(
      (await commerce.adminInvoices({}, { authData: mixedDesk })).invoices.map((r) => r.id),
    ).not.toContain(familyInvoice);
    expect(
      (await commerce.adminInvoices({ payerUserId: walkInId }, { authData: mixedDesk })).invoices,
    ).toEqual([]);
    const family = (
      await commerce.adminInvoices({ payerUserId: A.family.userID }, { authData: mixedDesk })
    ).invoices;
    expect(family.map((r) => r.id)).toContain(familyInvoice);
    expect(family.every((r) => !r.walkIn && !r.canDecide)).toBe(true);
  });

  it("canDecide: a payer and a coach get no admin row at all", async () => {
    // The payer reads their own invoice on the family route, which carries no decision.
    const own = await commerce.familyInvoice({ id: familyInvoice }, { authData: A.family });
    expect(own.id).toBe(familyInvoice);
    expect("canDecide" in own).toBe(false);
    await expect(
      commerce.adminInvoice({ id: familyInvoice }, { authData: A.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.adminInvoices({ payerUserId: A.family.userID }, { authData: A.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    await expect(
      commerce.adminInvoice({ id: familyInvoice }, { authData: coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(commerce.adminInvoices({}, { authData: coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("billingPaused: false while the academy bills, true (and no decisions) while paused", async () => {
    const live = (await commerce.adminInvoices({}, { authData: A.finance })).invoices;
    expect(live.every((r) => r.billingPaused === false)).toBe(true);

    const grants = [grant("finance", A.rootPath)];
    const readOnly = authAs({ tenantID: A.tenantId, grants, readOnly: true });
    const paused = (await commerce.adminInvoices({}, { authData: readOnly })).invoices;
    expect(paused.length).toBeGreaterThan(0);
    expect(paused.every((r) => r.billingPaused && !r.canDecide)).toBe(true);

    const suspended = authAs({ tenantID: A.tenantId, grants, suspended: true });
    const row = await commerce.adminInvoice({ id: familyInvoice }, { authData: suspended });
    expect(row).toMatchObject({ billingPaused: true, canDecide: false });
  });

  it("canDecide: a read-only API key never decides", async () => {
    const key = { ...A.finance, apiKeyAccess: "read" as const };
    const row = await commerce.adminInvoice({ id: familyInvoice }, { authData: key });
    expect(row.canDecide).toBe(false);
    expect(row.billingPaused).toBe(false);
  });
});

describe("invoice flag rules (pure)", () => {
  const T = "ten_flags";
  const path = "root.branch";
  const finance = authAs({ tenantID: T, grants: [grant("finance", "root")] });
  const desk = authAs({ tenantID: T, grants: [grant("front_desk", "root")] });
  const coach = authAs({ tenantID: T, grants: [grant("coach", "root")] });
  const guardian = authAs({ tenantID: T, grants: [grant("guardian", "root")] });
  const caller = (a: ReturnType<typeof authAs>) => ({ ...a, tenantID: T });

  it("billingPausedFor follows the session's read-only and suspended state", () => {
    expect(billingPausedFor({})).toBe(false);
    expect(billingPausedFor({ tenantReadOnly: false, tenantStatus: "active" })).toBe(false);
    expect(billingPausedFor({ tenantReadOnly: true })).toBe(true);
    expect(billingPausedFor({ tenantStatus: "suspended" })).toBe(true);
  });

  it("canDecideInvoice: finance at the invoice's scope only", () => {
    expect(canDecideInvoice(caller(finance), path)).toBe(true);
    expect(canDecideInvoice(caller(desk), path)).toBe(false);
    expect(canDecideInvoice(caller(coach), path)).toBe(false);
    expect(canDecideInvoice(caller(guardian), path)).toBe(false);
    const elsewhere = authAs({ tenantID: T, grants: [grant("finance", "root.other")] });
    expect(canDecideInvoice(caller(elsewhere), path)).toBe(false);
  });

  it("canDecideInvoice: never while paused, for a read key or a system job", () => {
    expect(canDecideInvoice({ ...caller(finance), tenantReadOnly: true }, path)).toBe(false);
    expect(canDecideInvoice({ ...caller(finance), tenantStatus: "suspended" }, path)).toBe(false);
    expect(canDecideInvoice({ ...caller(finance), apiKeyAccess: "read" }, path)).toBe(false);
    expect(canDecideInvoice({ ...caller(finance), apiKeyAccess: "write" }, path)).toBe(true);
    expect(canDecideInvoice({ ...caller(finance), readOnly: true }, path)).toBe(false);
  });
});
