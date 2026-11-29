import { beforeAll, describe, expect, it } from "vitest";
import { commerce, tenancy } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { thresholdNear } from "../actions/vat-status";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Owner decision 2026-11-12: the entity's VAT status. unconfirmed (default) and not_registered
 * charge no VAT; registered charges it from its effective date; two reminder answers.
 */

describe("the 80% reminder rule (pure)", () => {
  const t = { amountMinor: 37_500_000 };
  it("only when not registered and at or above 80% of the threshold", () => {
    expect(thresholdNear("not_registered", 30_000_000, t)).toBe(true); // exactly 80%
    expect(thresholdNear("not_registered", 29_999_999, t)).toBe(false);
    expect(thresholdNear("unconfirmed", 40_000_000, t)).toBe(false);
    expect(thresholdNear("registered", 40_000_000, t)).toBe(false);
    expect(thresholdNear("not_registered", 40_000_000, null)).toBe(false); // no guessed thresholds
  });
});

describe("VAT status on the legal entity", () => {
  let W: World;
  let kit: string;
  let entityId: string;

  const order = () =>
    commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: kit, quantity: 1 }],
        submit: true,
      },
      { authData: W.owner },
    );
  const status = () => commerce.vatStatus({ authData: W.owner });

  beforeAll(async () => {
    W = await makeWorld("vats");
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
    // The academy's invoicing entity is a fresh one with no answer yet: the world's registered
    // entity steps aside (its root assignment is cleared) and ours takes the root; Dubai inherits it.
    const ents = await tenancy.businessEntities({ authData: W.owner });
    for (const old of ents.entities.filter((x) => x.assignedScopeIds.includes(W.rootScopeId)))
      await tenancy.updateBusinessEntity(
        { idempotencyKey: idem(), id: old.id, patch: { assignedScopeIds: [] } },
        { authData: W.owner },
      );
    const e = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Unconfirmed LLC",
        country: "AE",
        type: "company",
        vatNumber: null,
        crNumber: null,
        address: "Sharjah",
      },
      { authData: W.owner },
    );
    entityId = e.id;
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [W.rootScopeId] } },
      { authData: W.owner },
    );
  });

  it("a new entity is unconfirmed: no VAT, and the banner answer is true (finance staff and owner only)", async () => {
    expect((await order()).total.amountMinor).toBe(50_000);
    expect(await status()).toMatchObject({
      entityId,
      vatStatus: "unconfirmed",
      vatStatusNeedsConfirming: true,
      vatThresholdNear: false,
    });
    expect(await commerce.vatStatus({ authData: W.finance })).toMatchObject({
      vatStatusNeedsConfirming: true,
    });
    await expect(commerce.vatStatus({ authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("confirming 'not registered' is audited, clears the banner state and still charges no VAT", async () => {
    const e = await tenancy.setEntityVatStatus(
      { idempotencyKey: idem(), id: entityId, status: "not_registered" },
      { authData: W.owner },
    );
    expect(e).toMatchObject({ vatStatus: "not_registered", vatEffectiveFrom: null });
    expect((await order()).total.amountMinor).toBe(50_000);
    expect(await status()).toMatchObject({
      vatStatus: "not_registered",
      vatStatusNeedsConfirming: false,
      lastInvoiceIssuedOn: expect.any(String),
    });
  });

  it("registered needs a valid number; from tomorrow charges none today, from today charges 5%", async () => {
    await expect(
      tenancy.setEntityVatStatus(
        { idempotencyKey: idem(), id: entityId, status: "registered" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      tenancy.setEntityVatStatus(
        { idempotencyKey: idem(), id: entityId, status: "registered", vatNumber: "12345" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await tenancy.setEntityVatStatus(
      {
        idempotencyKey: idem(),
        id: entityId,
        status: "registered",
        vatNumber: "100123456700003",
        effectiveFrom: tomorrow,
      },
      { authData: W.owner },
    );
    expect((await order()).total.amountMinor).toBe(50_000); // the day before: no VAT
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    for (const from of [yesterday, today]) {
      await tenancy.setEntityVatStatus(
        { idempotencyKey: idem(), id: entityId, status: "registered", effectiveFrom: from },
        { authData: W.owner },
      );
      const o = await order();
      expect(o.total.amountMinor).toBe(52_500); // on or after: VAT, so the PDF is a "Tax Invoice"
      expect(o.invoice?.rateBps).toBe(500);
    }
  });

  it("only owners / admins with settings.tenant.edit can change it", async () => {
    await expect(
      tenancy.setEntityVatStatus(
        { idempotencyKey: idem(), id: entityId, status: "not_registered" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("a TRN added later on an unconfirmed entity registers it (never a silent 0%)", async () => {
    // A fresh unconfirmed entity takes over the root.
    const ents = await tenancy.businessEntities({ authData: W.owner });
    for (const old of ents.entities.filter((x) => x.assignedScopeIds.includes(W.rootScopeId)))
      await tenancy.updateBusinessEntity(
        { idempotencyKey: idem(), id: old.id, patch: { assignedScopeIds: [] } },
        { authData: W.owner },
      );
    const e = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Later TRN LLC",
        country: "AE",
        type: "company",
        vatNumber: null,
        crNumber: null,
        address: "Ajman",
      },
      { authData: W.owner },
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [W.rootScopeId] } },
      { authData: W.owner },
    );
    expect((await order()).total.amountMinor).toBe(50_000);
    const after = await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { vatNumber: "100123456700003" } },
      { authData: W.owner },
    );
    expect(after).toMatchObject({ vatStatus: "registered" });
    expect(after.vatEffectiveFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await order()).total.amountMinor).toBe(52_500);
    // Clearing the number of a registered entity makes it not registered.
    const cleared = await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { vatNumber: null } },
      { authData: W.owner },
    );
    expect(cleared).toMatchObject({ vatStatus: "not_registered", vatEffectiveFrom: null });
  });
});
