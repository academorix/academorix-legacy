import { newPublicId, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, iam, accounts as identity } from "~encore/clients";

import { idem } from "#lib/testing";
import { InvoiceRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * OPS round 2 (api-admin.ts, api-zatca.ts): the dunning board's contract shape (payer, athlete,
 * full dunning state), case assignees from iam + bulk assignment, and Settings › Invoicing & tax
 * (entities from tenancy with masked numbers, ZATCA profiles here).
 */

let W: World;
let caseHandler: string;

beforeAll(async () => {
  W = await makeWorld("ops2");
  // A real `finance` grant in iam, so the assignee list has someone to offer.
  caseHandler = newPublicId("user");
  await identity.addMembership({
    userId: caseHandler,
    tenantId: W.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: caseHandler, role: "finance", scopeId: W.rootScopeId },
    { authData: W.owner },
  );
  const plan = await commerce.upsertPlan(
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
  );
  await commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId: plan.id,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      sourceKey: `ops2-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
});

describe("dunning board", () => {
  it("returns payer, athlete and the dunning state for an overdue invoice", async () => {
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    const inv = invoices[0]!;
    const past = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
    await withTenant(await getOrm(), W.owner, async (em) => {
      const row = await em.findOneOrFail(InvoiceRow, { id: inv.id }, { filters: { scope: false } });
      row.dueOn = past;
      await em.flush();
    });
    const { rows } = await commerce.adminDunning({ authData: W.finance });
    const r = rows.find((x) => x.invoiceId === inv.id)!;
    expect(r.payer.userId).toBe(W.family.userID);
    expect(typeof r.payer.name).toBe("string");
    expect(typeof r.athleteName).toBe("string");
    expect(r.state.daysOverdue).toBe(10);
    expect(r.state.stage).not.toBe("current");
    expect(r.state.last).not.toBeNull();
    expect(r.state.last!.on <= new Date().toISOString().slice(0, 10)).toBe(true);
    await expect(commerce.adminDunning({ authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});

describe("case assignment", () => {
  it("lists cases.manage holders and assigns many cases at once", async () => {
    const { assignees } = await commerce.adminAssignees({ authData: W.finance });
    expect(assignees).toContainEqual(
      expect.objectContaining({ userId: caseHandler, role: "finance" }),
    );
    const open = (subject: string) =>
      commerce.createCase(
        {
          idempotencyKey: idem(),
          payerUserId: W.family.userID,
          category: "billing",
          subject,
          description: "Charged twice for the same month — please check.",
        },
        { authData: W.finance },
      );
    const [c1, c2] = [await open("Double charge"), await open("Second double charge")];
    const r = await commerce.assignCases(
      { idempotencyKey: idem(), caseIds: [c1.id, c2.id], assigneeUserId: caseHandler },
      { authData: W.finance },
    );
    expect(r).toEqual({ ok: [c1.id, c2.id], failed: [] });
    const list = await commerce.adminCases(
      { assigneeUserId: caseHandler },
      { authData: W.finance },
    );
    expect(list.cases.map((c) => c.id)).toEqual(expect.arrayContaining([c1.id, c2.id]));
    expect(list.cases.find((c) => c.id === c1.id)?.status).toBe("in_progress");
  });

  it("refuses an assignee who doesn't handle cases, and a family caller", async () => {
    await expect(
      commerce.assignCases(
        { idempotencyKey: idem(), caseIds: [newPublicId("case")], assigneeUserId: W.family.userID },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(commerce.adminAssignees({ authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("an unknown case fails on its own", async () => {
    const r = await commerce.assignCases(
      { idempotencyKey: idem(), caseIds: [newPublicId("case")], assigneeUserId: null },
      { authData: W.finance },
    );
    expect(r.ok).toEqual([]);
    expect(r.failed[0]?.message).toMatch(/not found/);
  });
});

describe("Settings › Invoicing & tax", () => {
  it("shows both entities masked, the KSA regime with ZATCA gaps, and each node's entity", async () => {
    const v = await commerce.invoicingSettings({ authData: W.finance });
    expect(v.entities).toHaveLength(2);
    expect(JSON.stringify(v)).not.toContain("310122393500003");
    const sa = v.entities.find((e) => e.entity.country === "SA")!;
    expect(sa.regime).toMatchObject({ rateBps: 1500, eInvoicing: "zatca" });
    expect(sa.zatca).toBeNull();
    expect(sa.zatcaMissing).toContain("National address");
    const riyadh = v.scopes.find((s) => s.scopeId === W.riyadh.id)!;
    expect(riyadh).toMatchObject({ entityId: sa.entity.id, inheritedFrom: null });
    expect(v.scopes.find((s) => s.scopeId === W.dubai.id)?.inheritedFrom).toBe(W.rootScopeId);
    expect(v.numbering.invoicePrefix.length).toBeGreaterThan(0);
    expect(v.can.edit).toBe(false); // finance: no tax.manage
  });

  it("saves a ZATCA profile (owner) and the view reflects it; a UAE entity is refused", async () => {
    const v0 = await commerce.invoicingSettings({ authData: W.owner });
    const sa = v0.entities.find((e) => e.entity.country === "SA")!;
    const ae = v0.entities.find((e) => e.entity.country === "AE")!;
    const address = {
      street: "King Fahd Rd",
      buildingNumber: "1234",
      district: "Al Olaya",
      city: "Riyadh",
      postalCode: "12345",
      country: "SA",
    };
    const profile = {
      enabled: true,
      defaultKind: "simplified" as const,
      address,
      invoicePrefix: "RUH",
      onboarding: "not_started" as const,
    };
    await commerce.updateZatcaProfile(
      { idempotencyKey: idem(), entityId: sa.entity.id, ...profile },
      { authData: W.owner },
    );
    const v = await commerce.invoicingSettings({ authData: W.owner });
    const after = v.entities.find((e) => e.entity.id === sa.entity.id)!;
    expect(after.zatca).toMatchObject({ enabled: true, invoicePrefix: "RUH", nextIcv: 1 });
    expect(after.zatcaMissing).not.toContain("National address");
    await expect(
      commerce.updateZatcaProfile(
        { idempotencyKey: idem(), entityId: ae.entity.id, ...profile },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      commerce.updateZatcaProfile(
        { idempotencyKey: idem(), entityId: sa.entity.id, ...profile, invoicePrefix: "bad prefix" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
