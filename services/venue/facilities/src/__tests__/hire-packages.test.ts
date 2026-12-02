import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { quoteTotals } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { commerce, config, facilities } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import {
  authAs,
  gateTestOperator,
  grant,
  idem,
  outcomeOf,
} from "../../../../platform/service-kit/testing";
import type { GuestInvoicePaidV1 } from "../../../../pay/commerce/src/infra/topics";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  at,
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import {
  BookingRow,
  HirePackageRow,
  HirePackageSaleRow,
  HireQuoteRow,
} from "../database/entities/entities";
import { moneyGate } from "../modules/facilities/functions/gate.function";
import {
  onPackagePaid,
  PAID_TOO_LATE,
  quoteIdOfRef,
} from "../modules/venues/functions/hire-packages";
import { getOrm } from "../database/orm";
import { giveEntity } from "./testing";

/*
 * ACA-1498 (LV12): events and parties packages, sold through the one quote flow, its deposit and a guest pay link.
 * Written, not run here (the box runs no Encore suite); the pure rules run in the domain's hire-packages.test.ts.
 *
 * What this proves, against the threat model (apps/academorix/docs/src/internal/security/threat-model-event-packages-aca-1498.md):
 *   - flags off (the default): every endpoint answers not_found for every role and stores nothing; with the `payments`
 *     money module off every endpoint answers money_module_off before anything is read;
 *   - only `facilities.manage` makes or changes a package; a manager of another branch and another academy see nothing;
 *   - price tampering: a package quote's lines and totals come from the stored package and catalogue only; a `lines`
 *     field, a wrong end or too many guests is refused; the pay link charges exactly the quote's dueNowMinor;
 *   - self-approval: a quote anyone under 18 takes part in needs a SECOND manager before a pay link; the maker and a
 *     support session are refused; the database refuses a self-approved row (CHECK);
 *   - deposit replay: a second pay link mints a fresh token for the SAME invoice and the SAME held booking; a redelivered
 *     payment changes nothing twice; a payment that does not match changes nothing; the deposit is released once;
 *   - cross-tenant: another academy's package, quote, approval, pay link and withdrawal answer not_found, a payment
 *     message for another academy finds nothing, and RLS hides the rows;
 *   - a quote with a pay link out can't be declined or replaced, and its held space can't be cancelled by hand or by a
 *     blackout / maintenance block that cancels clashing bookings; a payment for a hold that is no longer pending
 *     confirms nothing;
 *   - the link never outlives the quote (w6 fix 14ee676c96, ported): it stops at the quote's validity and none is made
 *     after it; a payment that settles after the validity, or for a quote no longer open, is recorded but accepts
 *     nothing and lets the space go; a decline and a pay link for the same quote never both go through.
 */

const spy = vi.spyOn(auditRecorded, "publish");
afterEach(() => spy.mockClear());
const events = (action: string) =>
  spy.mock.calls.map(([e]) => e).filter((e) => e.action === action);

async function setFlag(tenantId: string, key: string, value: boolean | null) {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "packages test" },
    { authData: gateTestOperator },
  );
  moneyGate.reset();
}

const as = (authData: AuthData) => ({ authData });
const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

/** A manager's own session, as an operator acting for them inside a support grant. */
const supportSession = (a: AuthData): AuthData => ({
  ...a,
  actingFor: {
    operatorUserID: newPublicId("user"),
    operatorName: "Sam Support",
    grantID: newPublicId("supportGrant"),
    grantScope: "academy",
    sessionID: newPublicId("impersonationSession"),
    special: false,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  },
});

const PRICING = {
  currency: "AED",
  hourlyMinor: 20_000,
  peakHourlyMinor: 30_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4, 5, 6], from: "17:00", to: "22:00" }],
  depositMinor: 15_000,
};
const TERMS = { ending: "quote", minMinutes: 60, leadMinHours: 1, leadMaxDays: 60 };
// Invented people only.
const HIRER = {
  hirerName: "Mariam Haddad",
  hirerEmail: "mariam.haddad@hirer.example",
  hirerPhone: "+971 50 765 4321",
};

describe("events and parties packages", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let second: AuthData;
  let elsewhere: AuthData;
  let room = "";
  let lights = "";
  let partyId = "";
  const fakePackage = "fhp_00000000000000000000000000";
  const fakeQuote = "fhq_00000000000000000000000000";

  beforeAll(async () => {
    w = await opsWorld("pkga");
    other = await opsWorld("pkgb");
    await giveEntity(w, "2020-01-01");
    await giveEntity(other, "2020-01-01");
    second = authAs({
      tenantID: w.tenantId,
      grants: [grant("owner", w.rootPath)],
      name: "Second Owner",
    });
    elsewhere = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", `${w.rootPath}.elsewhere`)],
      name: "Other Branch",
    });
  });

  const packageBody = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    name: "Birthday party",
    kind: "party",
    durationMinutes: 120,
    priceMinor: 150_000,
    maxGuests: 20,
    depositMinor: 20_000,
    spaceIds: [w.resources.pitch1],
    included: room ? [{ extraId: room, count: 1 }] : [],
    ...over,
  });

  const quoteBody = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    kind: "hire",
    packageId: partyId,
    spaceId: w.resources.pitch1,
    start: at(3, "10:00").toISOString(),
    guests: 12,
    extras: lights ? [{ extraId: lights, count: 1 }] : [],
    validUntil: inDays(14),
    minorsTakePart: false,
    ...HIRER,
    ...over,
  });

  const everyCall = (who: AuthData) => {
    const k = () => idem();
    return [
      () => facilities.hirePackages(as(who)),
      () => facilities.createHirePackage(packageBody({ idempotencyKey: k() }), as(who)),
      () =>
        facilities.updateHirePackage(
          { ...packageBody({ idempotencyKey: k() }), packageId: fakePackage, version: 1 },
          as(who),
        ),
      () =>
        facilities.setHirePackageActive(
          { idempotencyKey: k(), packageId: fakePackage, version: 1, active: false },
          as(who),
        ),
      () =>
        facilities.approvePackageQuote(
          { idempotencyKey: k(), quoteId: fakeQuote, version: 1 },
          as(who),
        ),
      () => facilities.sendPackagePayLink({ idempotencyKey: k(), quoteId: fakeQuote }, as(who)),
      () =>
        facilities.withdrawPackagePayLink(
          { idempotencyKey: k(), quoteId: fakeQuote, reason: "test" },
          as(who),
        ),
    ];
  };

  const packageRows = async (who: OpsWorld) =>
    withTenant(await getOrm(), who.owner, (em) => em.count(HirePackageRow, {}));
  const saleOf = async (who: OpsWorld, quoteId: string) =>
    withTenant(await getOrm(), who.owner, (em) =>
      em.findOne(HirePackageSaleRow, { quoteId }, { refresh: true }),
    );
  const bookingOf = async (who: OpsWorld, bookingId: string) =>
    withTenant(await getOrm(), who.owner, (em) =>
      em.findOne(BookingRow, { id: bookingId }, { refresh: true }),
    );
  const sent = async (body: Record<string, unknown>, who: AuthData = w.owner) => {
    const q = await facilities.createHireQuote(quoteBody(body), as(who));
    return facilities.setHireQuoteStatus(
      { idempotencyKey: idem(), quoteId: q.id, version: q.version, to: "sent" },
      as(who),
    );
  };

  it("flags off (the default): every endpoint answers not_found for every role, and nothing is stored", async () => {
    for (const who of [w.owner, w.frontDesk, w.coach, w.guardian])
      for (const call of everyCall(who))
        expect(await outcomeOf(call())).toBe("facilities_hire_not_available");
    // hire on, packages still off: still not_found, and a package quote is refused before anything is read
    await setFlag(w.tenantId, "facilities.hireIncome", true);
    for (const call of everyCall(w.owner))
      expect(await outcomeOf(call())).toBe("facilities_packages_not_available");
    expect(
      await outcomeOf(
        facilities.createHireQuote(quoteBody({ packageId: fakePackage }), as(w.owner)),
      ),
    ).toBe("facilities_packages_not_available");
    expect(await packageRows(w)).toBe(0);
    expect(events("hire.package_created")).toHaveLength(0);
  });

  it("packages on, money module off: every endpoint answers money_module_off before anything is read", async () => {
    await setFlag(w.tenantId, "facilities.eventPackages", true);
    await setFlag(w.tenantId, "payments", false);
    for (const call of everyCall(w.owner)) expect(await outcomeOf(call())).toBe("money_module_off");
    expect(
      await outcomeOf(
        facilities.createHireQuote(quoteBody({ packageId: fakePackage }), as(w.owner)),
      ),
    ).toBe("money_module_off");
    expect(await packageRows(w)).toBe(0);
  });

  it("set up: everything on for both academies, the venue priced with a deposit, terms and extras", async () => {
    for (const t of [w.tenantId, other.tenantId]) {
      await setFlag(t, "facilities.hireIncome", true);
      await setFlag(t, "facilities.eventPackages", true);
      await setFlag(t, "facilities.hireDeposits", true);
      await setFlag(t, "payments", true);
    }
    await facilities.updateFacility(
      { idempotencyKey: idem(), resourceId: w.resources.venue, version: 0, pricing: PRICING },
      as(w.owner),
    );
    await facilities.setHireTerms(
      { idempotencyKey: idem(), spaceId: w.resources.pitch1, version: 0, ...TERMS },
      as(w.owner),
    );
    room = (
      await facilities.createHireExtra(
        {
          idempotencyKey: idem(),
          name: "Party room",
          kind: "room",
          priceMinor: 25_000,
          unit: "booking",
        },
        as(w.owner),
      )
    ).id;
    lights = (
      await facilities.createHireExtra(
        {
          idempotencyKey: idem(),
          name: "Floodlights",
          kind: "lights",
          priceMinor: 6_000,
          unit: "hour",
        },
        as(w.owner),
      )
    ).id;
    expect(room).toMatch(/^fhx_/);
  });

  it("the catalogue: a manager makes a package; refusals for bad fields, foreign spaces and non-managers", async () => {
    const made = await facilities.createHirePackage(packageBody(), as(w.owner));
    partyId = made.id;
    expect(made).toMatchObject({
      kind: "party",
      durationMinutes: 120,
      priceMinor: 150_000,
      currency: "AED",
      maxGuests: 20,
      depositMinor: 20_000,
      spaceIds: [w.resources.pitch1],
      included: [{ extraId: room, count: 1 }],
      active: true,
      version: 1,
      canManage: true,
    });
    // the audit holds numbers and words, never the package's name
    const [ev] = events("hire.package_created");
    expect(JSON.stringify(ev)).not.toContain("Birthday party");

    expect(
      await outcomeOf(facilities.createHirePackage(packageBody({ priceMinor: -5 }), as(w.owner))),
    ).toBe("facilities_package_invalid");
    expect(
      await outcomeOf(
        facilities.createHirePackage(packageBody({ durationMinutes: 50 }), as(w.owner)),
      ),
    ).toBe("facilities_package_invalid");
    expect(
      await outcomeOf(facilities.createHirePackage(packageBody({ kind: "wedding" }), as(w.owner))),
    ).toBe("facilities_package_invalid");
    // another academy's space is simply not one of this academy's
    expect(
      await outcomeOf(
        facilities.createHirePackage(
          packageBody({ spaceIds: [other.resources.pitch1] }),
          as(w.owner),
        ),
      ),
    ).toBe("facilities_package_space_invalid");
    // an included extra that is not this academy's
    expect(
      await outcomeOf(
        facilities.createHirePackage(
          packageBody({ included: [{ extraId: "fhx_00000000000000000000000000", count: 1 }] }),
          as(w.owner),
        ),
      ),
    ).toBe("facilities_package_extra_invalid");
    // only managers make packages
    for (const who of [w.frontDesk, w.coach, w.guardian])
      expect(await outcomeOf(facilities.createHirePackage(packageBody(), as(who)))).not.toBe("ok");
    // a manager of another branch does not see or change this branch's package
    const seen = await facilities.hirePackages(as(elsewhere)).then(
      (r) => r.packages.map((p) => p.id),
      () => [],
    );
    expect(seen).not.toContain(partyId);
    expect(
      await outcomeOf(
        facilities.updateHirePackage(
          { ...packageBody(), packageId: partyId, version: 1 },
          as(elsewhere),
        ),
      ),
    ).not.toBe("ok");
  });

  it("update and switch: a stale version is aborted; another academy gets not_found", async () => {
    const up = await facilities.updateHirePackage(
      { ...packageBody({ priceMinor: 160_000 }), packageId: partyId, version: 1 },
      as(w.owner),
    );
    expect(up).toMatchObject({ priceMinor: 160_000, version: 2 });
    expect(
      await outcomeOf(
        facilities.updateHirePackage(
          { ...packageBody(), packageId: partyId, version: 1 },
          as(w.owner),
        ),
      ),
    ).toBe("facilities_package_changed_while_you_were");
    expect(
      await outcomeOf(
        facilities.updateHirePackage(
          { ...packageBody(), packageId: partyId, version: 2 },
          as(other.owner),
        ),
      ),
    ).toBe("facilities_package_not_found");
    expect(
      await outcomeOf(
        facilities.setHirePackageActive(
          { idempotencyKey: idem(), packageId: partyId, version: 2, active: false },
          as(other.owner),
        ),
      ),
    ).toBe("facilities_package_not_found");
    expect((await facilities.hirePackages(as(other.owner))).packages).toEqual([]);
    // back to the first price for the quotes below
    await facilities.updateHirePackage(
      { ...packageBody({ priceMinor: 150_000 }), packageId: partyId, version: 2 },
      as(w.owner),
    );
  });

  it("a package quote is priced from the stored package only (no tampering), its end follows from its length", async () => {
    const q = await facilities.createHireQuote(quoteBody(), as(w.owner));
    const start = at(3, "10:00");
    expect(q.start).toBe(start.toISOString());
    expect(q.end).toBe(new Date(start.getTime() + 120 * 60_000).toISOString());
    expect(q.lines).toEqual([
      { key: `package:${partyId}`, quantity: 1, unitMinor: 150_000, amountMinor: 150_000 },
      { key: `package_extra:${room}`, quantity: 1, unitMinor: 0, amountMinor: 0 },
      { key: `extra:${lights}`, quantity: 2, unitMinor: 6_000, amountMinor: 12_000 },
    ]);
    // the package's own deposit (not the space's), and the hire's VAT-included totals
    expect(q.depositMinor).toBe(20_000);
    expect(q.totals).toEqual(
      quoteTotals({
        vat: { mode: "included", rateBps: q.vatRateBps },
        currency: "AED",
        lines: q.lines,
        depositMinor: 20_000,
        payToConfirmBps: 10_000,
      }),
    );
    expect(q.totals.dueNowMinor).toBe(q.totals.totalMinor + 20_000);
    expect(q.packageSale).toMatchObject({
      packageId: partyId,
      packageVersion: 3,
      guests: 12,
      state: "quoted",
      needsApproval: false,
      bookingId: null,
      payLinkCount: 0,
    });

    // amounts from the request are refused, not used
    expect(
      await outcomeOf(
        facilities.createHireQuote(
          quoteBody({ lines: [{ name: "Cheaper", quantity: 1, unitMinor: 1 }] }),
          as(w.owner),
        ),
      ),
    ).toBe("facilities_hire_quote_invalid");
    expect(
      await outcomeOf(
        facilities.createHireQuote(quoteBody({ payToConfirmBps: 1_000 }), as(w.owner)),
      ),
    ).toBe("facilities_hire_quote_invalid");
    expect(
      await outcomeOf(
        facilities.createHireQuote(quoteBody({ end: at(3, "11:00").toISOString() }), as(w.owner)),
      ),
    ).toBe("facilities_hire_quote_window_invalid");
    expect(
      await outcomeOf(facilities.createHireQuote(quoteBody({ guests: 21 }), as(w.owner))),
    ).toBe("facilities_package_guests_invalid");
    expect(
      await outcomeOf(
        facilities.createHireQuote(quoteBody({ spaceId: w.resources.pitch2 }), as(w.owner)),
      ),
    ).toBe("facilities_package_space_invalid");
    // a package of another academy is not_found; a package as a sponsorship is refused
    expect(await outcomeOf(facilities.createHireQuote(quoteBody(), as(other.owner)))).not.toBe(
      "ok",
    );
    expect(
      await outcomeOf(
        facilities.createHireQuote(
          quoteBody({
            kind: "sponsorship",
            start: undefined,
            extras: undefined,
            lines: [{ name: "Banner", quantity: 1, unitMinor: 1_000 }],
          }),
          as(w.owner),
        ),
      ),
    ).toBe("facilities_hire_quote_invalid");
  });

  it("anyone under 18 takes part: no deposit, and a second manager approves before any pay link", async () => {
    const q = await sent({ minorsTakePart: true, start: at(4, "10:00").toISOString() });
    expect(q.depositMinor).toBe(0);
    const sale = q.packageSale;
    expect(sale?.needsApproval).toBe(true);
    const version = sale?.version ?? 0;
    // no pay link before the approval
    expect(
      await outcomeOf(
        facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId: q.id }, as(w.owner)),
      ),
    ).toBe("facilities_package_needs_approval");
    // the maker can't approve their own quote, and nobody approves inside a support session
    expect(
      await outcomeOf(
        facilities.approvePackageQuote(
          { idempotencyKey: idem(), quoteId: q.id, version },
          as(w.owner),
        ),
      ),
    ).toBe("facilities_package_self_approval");
    expect(
      await outcomeOf(
        facilities.approvePackageQuote(
          { idempotencyKey: idem(), quoteId: q.id, version },
          as(supportSession(second)),
        ),
      ),
    ).toBe("facilities_package_approval_in_support_session");
    // another academy can't approve it
    expect(
      await outcomeOf(
        facilities.approvePackageQuote(
          { idempotencyKey: idem(), quoteId: q.id, version },
          as(other.owner),
        ),
      ),
    ).toBe("facilities_hire_quote_not_found");
    // a second manager approves; the same key replays the same answer; a second approval is refused
    const key = idem();
    const approved = await facilities.approvePackageQuote(
      { idempotencyKey: key, quoteId: q.id, version },
      as(second),
    );
    expect(approved.packageSale).toMatchObject({ approvedBy: second.userID });
    const replay = await facilities.approvePackageQuote(
      { idempotencyKey: key, quoteId: q.id, version },
      as(second),
    );
    expect(replay.packageSale?.version).toBe(approved.packageSale?.version);
    expect(
      await outcomeOf(
        facilities.approvePackageQuote(
          { idempotencyKey: idem(), quoteId: q.id, version: approved.packageSale?.version ?? 0 },
          as(second),
        ),
      ),
    ).toBe("facilities_package_already_approved");
    expect(events("hire.package_quote_approved")).toHaveLength(1);
    // a quote nobody under 18 takes part in needs no approval
    const plain = await sent({ start: at(5, "10:00").toISOString() });
    expect(
      await outcomeOf(
        facilities.approvePackageQuote(
          { idempotencyKey: idem(), quoteId: plain.id, version: plain.packageSale?.version ?? 0 },
          as(second),
        ),
      ),
    ).toBe("facilities_package_approval_not_needed");
  });

  it("the database refuses a self-approved sale (second-person CHECK)", async () => {
    const q = await sent({ minorsTakePart: true, start: at(6, "10:00").toISOString() });
    const sale = await saleOf(w, q.id);
    await expect(
      withTenant(await getOrm(), w.owner, (em) =>
        em.nativeUpdate(
          HirePackageSaleRow,
          { quoteId: q.id },
          { approvedBy: sale?.quoteCreatedBy ?? w.owner.userID, approvedAt: new Date() },
        ),
      ),
    ).rejects.toThrow();
    expect((await saleOf(w, q.id))?.approvedBy ?? null).toBeNull();
  });

  describe("the pay link, the payment and the deposit", () => {
    let quoteId = "";
    let invoiceId = "";
    let bookingId = "";
    let dueNow = 0;

    it("a draft takes no link; a sent quote's link holds the space and charges exactly what is due now", async () => {
      const draft = await facilities.createHireQuote(
        quoteBody({ start: at(7, "10:00").toISOString() }),
        as(w.owner),
      );
      expect(
        await outcomeOf(
          facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId: draft.id }, as(w.owner)),
        ),
      ).toBe("facilities_package_pay_link_not_sendable");
      const q = await facilities.setHireQuoteStatus(
        { idempotencyKey: idem(), quoteId: draft.id, version: draft.version, to: "sent" },
        as(w.owner),
      );
      quoteId = q.id;
      dueNow = q.totals.dueNowMinor;
      const link = await facilities.sendPackagePayLink(
        { idempotencyKey: idem(), quoteId },
        as(w.owner),
      );
      expect(link.totalMinor).toBe(dueNow);
      expect(link.currency).toBe("AED");
      expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // ACA-2952 u5: the token in the fragment, never the path.
      expect(link.url.endsWith(`/pay#token=${link.token}`)).toBe(true);
      expect(link.sale.packageSale).toMatchObject({ state: "awaiting_payment", payLinkCount: 1 });
      bookingId = link.sale.packageSale?.bookingId ?? "";
      const held = await bookingOf(w, bookingId);
      expect(held).toMatchObject({
        status: "pending_payment",
        kind: "hire",
        customerKind: "external",
        headcount: 12,
        depositMinor: 20_000,
        depositStatus: "pending",
      });
      const sale = await saleOf(w, quoteId);
      invoiceId = sale?.invoiceId ?? "";
      expect(invoiceId).toMatch(/^inv_/);
      // the token is never stored or audited
      expect(JSON.stringify(spy.mock.calls)).not.toContain(link.token);
    });

    it("replay: a second link mints a fresh token for the SAME invoice and the SAME held booking", async () => {
      const again = await facilities.sendPackagePayLink(
        { idempotencyKey: idem(), quoteId },
        as(w.owner),
      );
      expect(again.sale.packageSale).toMatchObject({ bookingId, payLinkCount: 2 });
      expect((await saleOf(w, quoteId))?.invoiceId).toBe(invoiceId);
      const orders = await commerce.externalOrders(
        { externalRefs: [`hire-quote:${quoteId}`] },
        as(w.owner),
      );
      expect(orders.orders).toHaveLength(1);
      expect(orders.orders[0]?.amount.amountMinor).toBe(dueNow);
    });

    it("cross-tenant and other branches: the quote's link, approval and withdrawal are not_found", async () => {
      for (const who of [other.owner])
        for (const call of [
          () => facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId }, as(who)),
          () =>
            facilities.withdrawPackagePayLink(
              { idempotencyKey: idem(), quoteId, reason: "x" },
              as(who),
            ),
          () => facilities.hireQuote({ quoteId }, as(who)),
        ])
          expect(await outcomeOf(call())).toBe("facilities_hire_quote_not_found");
      expect(
        await outcomeOf(
          facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId }, as(elsewhere)),
        ),
      ).not.toBe("ok");
      // RLS: under the other academy the rows simply are not there
      const seen = await withTenant(await getOrm(), other.owner, async (em) => ({
        sales: await em.count(HirePackageSaleRow, {}),
        packages: await em.count(HirePackageRow, {}),
      }));
      expect(seen).toEqual({ sales: 0, packages: 0 });
    });

    it("a quote with a link out can't be declined or replaced, and its held space can't be cancelled by hand", async () => {
      const q = await facilities.hireQuote({ quoteId }, as(w.owner));
      expect(
        await outcomeOf(
          facilities.setHireQuoteStatus(
            { idempotencyKey: idem(), quoteId, version: q.version, to: "declined" },
            as(w.owner),
          ),
        ),
      ).toBe("facilities_hire_quote_pay_link_open");
      expect(
        await outcomeOf(
          facilities.replaceHireQuote({ ...quoteBody(), quoteId, version: q.version }, as(w.owner)),
        ),
      ).toBe("facilities_hire_quote_pay_link_open");
      expect(
        await outcomeOf(
          facilities.cancelFacilityBooking(
            { idempotencyKey: idem(), bookingId, reason: "by hand" },
            as(w.owner),
          ),
        ),
      ).toBe("facilities_booking_held_by_pay_link");
      // nor by a blackout or maintenance block that cancels the bookings it clashes with
      const hold = await bookingOf(w, bookingId);
      for (const kind of ["blackout", "maintenance"])
        expect(
          await outcomeOf(
            facilities.addFacilityBlock(
              {
                idempotencyKey: idem(),
                resourceId: hold?.resourceId ?? "",
                kind,
                reason: "Pitch resurfacing",
                start: hold?.startsAt.toISOString() ?? "",
                end: hold?.endsAt.toISOString() ?? "",
                cancelClashingBookings: true,
              },
              as(w.owner),
            ),
          ),
        ).toBe("facilities_booking_held_by_pay_link");
      expect(await bookingOf(w, bookingId)).toMatchObject({
        status: "pending_payment",
        depositStatus: "pending",
      });
      expect((await saleOf(w, quoteId))?.state).toBe("awaiting_payment");
      // another quote for the same time can't hold the space
      const clash = await sent({ start: at(7, "10:30").toISOString() });
      expect(
        await outcomeOf(
          facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId: clash.id }, as(w.owner)),
        ),
      ).toBe("facilities_package_space_taken");
    });

    it("a payment that does not match, for another invoice or another academy, changes nothing", async () => {
      const base: GuestInvoicePaidV1 = {
        version: 1,
        dedupeKey: `guest-invoice-paid:${invoiceId}`,
        tenantId: w.tenantId,
        externalRef: `hire-quote:${quoteId}`,
        invoiceId,
        amountMinor: dueNow,
        currency: "AED",
        paidAt: new Date().toISOString(),
      };
      await onPackagePaid({ ...base, amountMinor: dueNow - 1 });
      await onPackagePaid({ ...base, currency: "SAR" });
      await onPackagePaid({ ...base, invoiceId: "inv_00000000000000000000000000" });
      await onPackagePaid({ ...base, tenantId: other.tenantId });
      await onPackagePaid({ ...base, externalRef: `booking:${bookingId}` });
      expect((await saleOf(w, quoteId))?.state).toBe("awaiting_payment");
      expect((await bookingOf(w, bookingId))?.status).toBe("pending_payment");
      expect(quoteIdOfRef(`hire-quote:${quoteId}`)).toBe(quoteId);
      expect(quoteIdOfRef("hire-quote:not-a-quote")).toBeNull();
    });

    it("paid (the signed provider path's event): booking confirmed, deposit held, quote accepted, once", async () => {
      // the money really comes in (at the desk here; a pay link's card in production) so the deposit can go back
      const [order] = (
        await commerce.externalOrders({ externalRefs: [`hire-quote:${quoteId}`] }, as(w.owner))
      ).orders;
      await commerce.recordDeskPayment(
        { idempotencyKey: idem(), id: order?.orderId ?? "", method: "cash", reference: "PKG-1" },
        as(w.frontDesk),
      );
      const msg: GuestInvoicePaidV1 = {
        version: 1,
        dedupeKey: `guest-invoice-paid:${invoiceId}`,
        tenantId: w.tenantId,
        externalRef: `hire-quote:${quoteId}`,
        invoiceId,
        amountMinor: dueNow,
        currency: "AED",
        paidAt: new Date().toISOString(),
      };
      await onPackagePaid(msg);
      const sale = await saleOf(w, quoteId);
      expect(sale).toMatchObject({ state: "paid", paidMinor: dueNow });
      const b = await bookingOf(w, bookingId);
      expect(b).toMatchObject({ status: "confirmed", orderPaid: true, depositStatus: "held" });
      const q = await withTenant(await getOrm(), w.owner, (em) =>
        em.findOne(HireQuoteRow, { id: quoteId }, { refresh: true }),
      );
      expect(q?.status).toBe("accepted");
      // a redelivery changes nothing twice
      const before = { sale: sale?.version, booking: b?.version, quote: q?.version };
      await onPackagePaid(msg);
      const after = {
        sale: (await saleOf(w, quoteId))?.version,
        booking: (await bookingOf(w, bookingId))?.version,
        quote: (
          await withTenant(await getOrm(), w.owner, (em) =>
            em.findOne(HireQuoteRow, { id: quoteId }, { refresh: true }),
          )
        )?.version,
      };
      expect(after).toEqual(before);
      expect(events("hire.package_paid")).toHaveLength(1);
      // a paid quote takes no new link and no withdrawal
      expect(
        await outcomeOf(
          facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId }, as(w.owner)),
        ),
      ).toBe("facilities_package_already_paid");
      expect(
        await outcomeOf(
          facilities.withdrawPackagePayLink(
            { idempotencyKey: idem(), quoteId, reason: "x" },
            as(w.owner),
          ),
        ),
      ).toBe("facilities_package_already_paid");
    });

    it("after the event the deposit goes back once, from the quote's invoice, never to a wallet", async () => {
      // the event is over (moved into the past here)
      await withTenant(await getOrm(), w.owner, (em) =>
        em.execute(
          `UPDATE facility_bookings SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = ?`,
          [fromPublicId("facilityBooking", bookingId)],
        ),
      );
      // commerce refuses a malformed ref from any caller
      expect(
        await outcomeOf(
          commerce.releaseBookingDeposit(
            { bookingId, note: "x", externalRef: `booking:${bookingId}` },
            as(w.owner),
          ),
        ),
      ).toBe("commerce_externalref_is_malformed");
      const key = idem();
      const view = await facilities.settleFacilityDeposit(
        { idempotencyKey: key, bookingId, decision: "release", reason: "" },
        as(w.owner),
      );
      expect(view.deposit?.status).toBe("released");
      const released = events("facility_booking.deposit_settled");
      expect(released).toHaveLength(1);
      expect(JSON.stringify(released[0])).toContain("20000");
      // a replay of the release refunds nothing twice (commerce keys it per booking)
      const again = await commerce.releaseBookingDeposit(
        { bookingId, note: "again", externalRef: `hire-quote:${quoteId}` },
        as(w.owner),
      );
      expect(again.amountMinor).toBe(20_000);
    });

    it("a payment for a hold that is no longer pending confirms nothing and accepts nothing", async () => {
      const q = await sent({ start: at(9, "10:00").toISOString() });
      const link = await facilities.sendPackagePayLink(
        { idempotencyKey: idem(), quoteId: q.id },
        as(w.owner),
      );
      const held = link.sale.packageSale?.bookingId ?? "";
      const sale = await saleOf(w, q.id);
      const paidInvoice = sale?.invoiceId ?? "";
      expect(paidInvoice).toMatch(/^inv_/);
      // the hold goes by a path other than the withdrawal (as a block did before it was refused)
      await withTenant(await getOrm(), w.owner, (em) =>
        em.nativeUpdate(
          BookingRow,
          { id: held },
          { status: "cancelled", cancelReason: "Blackout: test", depositStatus: "none" },
        ),
      );
      const msg: GuestInvoicePaidV1 = {
        version: 1,
        dedupeKey: `guest-invoice-paid:${paidInvoice}`,
        tenantId: w.tenantId,
        externalRef: `hire-quote:${q.id}`,
        invoiceId: paidInvoice,
        amountMinor: q.totals.dueNowMinor,
        currency: "AED",
        paidAt: new Date().toISOString(),
      };
      spy.mockClear();
      await onPackagePaid(msg);
      await onPackagePaid(msg);
      expect(await saleOf(w, q.id)).toMatchObject({
        state: "awaiting_payment",
        paidMinor: null,
        version: sale?.version,
      });
      expect(await bookingOf(w, held)).toMatchObject({
        status: "cancelled",
        orderPaid: false,
        depositStatus: "none",
      });
      const after = await withTenant(await getOrm(), w.owner, (em) =>
        em.findOne(HireQuoteRow, { id: q.id }, { refresh: true }),
      );
      expect(after?.status).not.toBe("accepted");
      expect(events("hire.package_paid")).toHaveLength(0);
    });

    it("the link never outlives the quote: it stops when the validity ends, and none is made after it", async () => {
      const q = await sent({ start: at(10, "10:00").toISOString(), validUntil: inDays(1) });
      const link = await facilities.sendPackagePayLink(
        { idempotencyKey: idem(), quoteId: q.id },
        as(w.owner),
      );
      expect(Date.parse(link.expiresAt)).toBeLessThanOrEqual(Date.parse(q.validUntil));
      expect(Date.parse(link.expiresAt)).toBeGreaterThan(Date.now());
      // a quote whose validity has passed gets no link, and no invoice is made for it
      const late = await sent({ start: at(10, "14:00").toISOString() });
      await withTenant(await getOrm(), w.owner, (em) =>
        em.nativeUpdate(
          HireQuoteRow,
          { id: late.id },
          { validUntil: new Date(Date.now() - 60_000) },
        ),
      );
      expect(
        await outcomeOf(
          facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId: late.id }, as(w.owner)),
        ),
      ).toBe("facilities_hire_quote_validity_passed");
      expect(
        (await commerce.externalOrders({ externalRefs: [`hire-quote:${late.id}`] }, as(w.owner)))
          .orders,
      ).toHaveLength(0);
      expect((await saleOf(w, late.id))?.bookingId ?? null).toBeNull();
    });

    it("a payment that settles after the quote's validity is recorded, accepts nothing and lets the space go", async () => {
      const q = await sent({ start: at(11, "10:00").toISOString() });
      const link = await facilities.sendPackagePayLink(
        { idempotencyKey: idem(), quoteId: q.id },
        as(w.owner),
      );
      const held = link.sale.packageSale?.bookingId ?? "";
      const paidInvoice = (await saleOf(w, q.id))?.invoiceId ?? "";
      // the validity ends while a payment started on the link is still settling (3-D Secure)
      const ended = new Date(Date.now() - 60_000);
      await withTenant(await getOrm(), w.owner, (em) =>
        em.nativeUpdate(HireQuoteRow, { id: q.id }, { validUntil: ended }),
      );
      const msg: GuestInvoicePaidV1 = {
        version: 1,
        dedupeKey: `guest-invoice-paid:${paidInvoice}`,
        tenantId: w.tenantId,
        externalRef: `hire-quote:${q.id}`,
        invoiceId: paidInvoice,
        amountMinor: q.totals.dueNowMinor,
        currency: "AED",
        paidAt: new Date().toISOString(),
      };
      spy.mockClear();
      await onPackagePaid(msg);
      // the money is recorded on the sale (the refund goes through Payments) ...
      const sale = await saleOf(w, q.id);
      expect(sale).toMatchObject({ state: "paid", paidMinor: q.totals.dueNowMinor });
      // ... but the quote is not accepted and the space is let go, its deposit never held
      const after = await withTenant(await getOrm(), w.owner, (em) =>
        em.findOne(HireQuoteRow, { id: q.id }, { refresh: true }),
      );
      expect(after?.status).toBe("expired");
      expect(await bookingOf(w, held)).toMatchObject({
        status: "cancelled",
        orderPaid: false,
        depositStatus: "none",
        cancelReason: PAID_TOO_LATE,
      });
      const paid = events("hire.package_paid");
      expect(paid).toHaveLength(1);
      expect(JSON.stringify(paid[0])).toContain('"quoteOpen"');
      // a redelivery changes nothing twice
      await onPackagePaid(msg);
      expect((await saleOf(w, q.id))?.version).toBe(sale?.version);
      expect(events("hire.package_paid")).toHaveLength(1);
    });

    it("a payment for a quote that is no longer sent or viewed accepts nothing and lets the space go", async () => {
      const q = await sent({ start: at(12, "10:00").toISOString() });
      const link = await facilities.sendPackagePayLink(
        { idempotencyKey: idem(), quoteId: q.id },
        as(w.owner),
      );
      const held = link.sale.packageSale?.bookingId ?? "";
      const paidInvoice = (await saleOf(w, q.id))?.invoiceId ?? "";
      // closed by a path other than the guarded moves (they refuse while the link is out)
      await withTenant(await getOrm(), w.owner, (em) =>
        em.nativeUpdate(HireQuoteRow, { id: q.id }, { status: "declined" }),
      );
      await onPackagePaid({
        version: 1,
        dedupeKey: `guest-invoice-paid:${paidInvoice}`,
        tenantId: w.tenantId,
        externalRef: `hire-quote:${q.id}`,
        invoiceId: paidInvoice,
        amountMinor: q.totals.dueNowMinor,
        currency: "AED",
        paidAt: new Date().toISOString(),
      });
      const after = await withTenant(await getOrm(), w.owner, (em) =>
        em.findOne(HireQuoteRow, { id: q.id }, { refresh: true }),
      );
      expect(after?.status).toBe("declined");
      expect((await saleOf(w, q.id))?.state).toBe("paid");
      expect(await bookingOf(w, held)).toMatchObject({ status: "cancelled", orderPaid: false });
    });

    it("a decline and a pay link for the same quote never both go through (one facilities lock)", async () => {
      for (const hour of ["10:00", "14:00", "18:00"]) {
        const q = await sent({ start: at(13, hour).toISOString() });
        const [declined, linked] = await Promise.all([
          outcomeOf(
            facilities.setHireQuoteStatus(
              { idempotencyKey: idem(), quoteId: q.id, version: q.version, to: "declined" },
              as(w.owner),
            ),
          ),
          outcomeOf(
            facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId: q.id }, as(w.owner)),
          ),
        ]);
        expect([declined, linked].filter((o) => o === "ok")).toHaveLength(1);
        const now = await withTenant(await getOrm(), w.owner, (em) =>
          em.findOne(HireQuoteRow, { id: q.id }, { refresh: true }),
        );
        const sale = await saleOf(w, q.id);
        // whichever won, the other was refused: a declined quote holds no space and has no live link
        expect(now?.status === "declined").toBe(declined === "ok");
        expect(sale?.state === "awaiting_payment").toBe(linked === "ok");
        expect(sale?.bookingId != null).toBe(linked === "ok");
        if (linked === "ok")
          await facilities.withdrawPackagePayLink(
            { idempotencyKey: idem(), quoteId: q.id, reason: "Test tidy-up" },
            as(w.owner),
          );
      }
    });

    it("withdraw: the unpaid invoice is voided, the space let go, and the quote can be declined", async () => {
      const q = await sent({ start: at(8, "10:00").toISOString() });
      const link = await facilities.sendPackagePayLink(
        { idempotencyKey: idem(), quoteId: q.id },
        as(w.owner),
      );
      const held = link.sale.packageSale?.bookingId ?? "";
      expect(
        await outcomeOf(
          facilities.withdrawPackagePayLink(
            { idempotencyKey: idem(), quoteId: q.id, reason: "" },
            as(w.owner),
          ),
        ),
      ).toBe("facilities_give_reason_hirer_sees");
      const out = await facilities.withdrawPackagePayLink(
        { idempotencyKey: idem(), quoteId: q.id, reason: "Date changed" },
        as(w.owner),
      );
      expect(out.packageSale?.state).toBe("withdrawn");
      expect((await bookingOf(w, held))?.status).toBe("cancelled");
      const [order] = (
        await commerce.externalOrders({ externalRefs: [`hire-quote:${q.id}`] }, as(w.owner))
      ).orders;
      expect(order?.orderStatus).toBe("cancelled");
      // final for this quote: no new link (replace the quote to sell again), and it can now be declined
      expect(
        await outcomeOf(
          facilities.sendPackagePayLink({ idempotencyKey: idem(), quoteId: q.id }, as(w.owner)),
        ),
      ).toBe("facilities_package_pay_link_withdrawn");
      const fresh = await facilities.hireQuote({ quoteId: q.id }, as(w.owner));
      const declined = await facilities.setHireQuoteStatus(
        { idempotencyKey: idem(), quoteId: q.id, version: fresh.version, to: "declined" },
        as(w.owner),
      );
      expect(declined.status).toBe("declined");
    });
  });

  it("switched off: no new quote is made from the package (quotes already made stand)", async () => {
    const list = await facilities.hirePackages(as(w.owner));
    const pkg = list.packages.find((p) => p.id === partyId);
    await facilities.setHirePackageActive(
      { idempotencyKey: idem(), packageId: partyId, version: pkg?.version ?? 0, active: false },
      as(w.owner),
    );
    expect(
      await outcomeOf(
        facilities.createHireQuote(quoteBody({ start: at(9, "10:00").toISOString() }), as(w.owner)),
      ),
    ).toBe("facilities_package_off");
    // families and front desk never see a switched-off package
    const seen = await facilities.hirePackages(as(w.frontDesk)).then(
      (r) => r.packages.map((p) => p.id),
      () => [],
    );
    expect(seen).not.toContain(partyId);
    await facilities.setHirePackageActive(
      {
        idempotencyKey: idem(),
        packageId: partyId,
        version: (pkg?.version ?? 0) + 1,
        active: true,
      },
      as(w.owner),
    );
  });

  it("the public offer: switched-on packages with names and prices only, and not_found while off", async () => {
    const offer = await facilities.siteHirePackages({ tenantId: w.tenantId });
    const party = offer.packages.find((p) => p.id === partyId);
    expect(party).toMatchObject({
      name: "Birthday party",
      kind: "party",
      durationMinutes: 120,
      priceMinor: 150_000,
      maxGuests: 20,
      included: [{ name: "Party room", count: 1 }],
    });
    expect(party?.spaces.map((s) => s.id)).toEqual([w.resources.pitch1]);
    // nothing about any hire or hirer
    expect(JSON.stringify(offer)).not.toContain(HIRER.hirerEmail);
    expect(JSON.stringify(offer)).not.toContain(HIRER.hirerName);
    await setFlag(other.tenantId, "facilities.eventPackages", false);
    expect(await outcomeOf(facilities.siteHirePackages({ tenantId: other.tenantId }))).toBe(
      "facilities_packages_not_available",
    );
    expect(await outcomeOf(facilities.siteHirePackages({ tenantId: "not-a-tenant" }))).toBe(
      "facilities_packages_not_available",
    );
  });
});
