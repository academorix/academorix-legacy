import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * School invoices and split charges (ACA-783, slice 2): finance staff invoice a school directly
 * (VAT by the issuing branch, due after the account's terms, the school named as the buyer), draw a
 * purchase order down to its hard cap, and split one charge between schools and families. Another
 * academy sees none of it; a branch-only finance role is refused; nothing half-issues.
 */

let A: World;
let B: World;
let omar: string;
let layla: string;

const letters = () =>
  Math.random()
    .toString(36)
    .replace(/[^a-z]/g, "")
    .slice(0, 6) || "abcdef";

const newAthlete = async (who: AuthData, first: string) =>
  (
    await people.createAthlete(
      {
        idempotencyKey: idem(),
        athlete: {
          firstName: first,
          lastName: `Test${letters()}`,
          dateOfBirth: "2016-04-02",
          gender: "male",
        },
        // A pupil is under 18, and an athlete under 18 needs a guardian (athlete-drafts' minor rule).
        guardians: [
          {
            firstName: "Mona",
            lastName: `Parent${letters()}`,
            email: `parent.${letters()}@example.com`,
            phone: "+971 50 111 2222",
            relationship: "mother",
            communication: { channels: ["email"], language: "en" },
          },
        ],
        documents: [],
        enrollment: null,
        membership: null,
      },
      { authData: who },
    )
  ).athlete.id;

type SaveAccountRequest = Parameters<typeof commerce.saveBillingAccount>[0];

const saveAccount = (who: AuthData, over: Partial<SaveAccountRequest> = {}) =>
  commerce.saveBillingAccount(
    {
      idempotencyKey: idem(),
      legalName: `School ${letters()}`,
      currency: "AED",
      contactName: "Mariam Bursar",
      contactEmail: "bursar@school.example",
      taxNumber: "100999888700003",
      termsDays: 45,
      ...over,
    },
    { authData: who },
  );

const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);

const invoiceSchool = (
  who: AuthData,
  accountId: string,
  unitMinor: number,
  over: { purchaseOrderId?: string; scopeId?: string } = {},
) =>
  commerce.issueSchoolInvoice(
    {
      idempotencyKey: idem(),
      id: accountId,
      scopeId: over.scopeId ?? A.dubai.id,
      lines: [{ description: "Term 1 coaching", quantity: 1, unitMinor }],
      purchaseOrderId: over.purchaseOrderId,
    },
    { authData: who },
  );

beforeAll(async () => {
  A = await makeWorld("schinva");
  B = await makeWorld("schinvb");
  omar = await newAthlete(A.owner, "Omar");
  layla = await newAthlete(A.owner, "Layla");
});

describe("school invoices", () => {
  it("bills the school: lines before VAT, the branch's VAT, due after the terms, named on the invoice list", async () => {
    const acc = await saveAccount(A.finance, { legalName: "Al Noor International School" });
    const inv = await commerce.issueSchoolInvoice(
      {
        idempotencyKey: idem(),
        id: acc.id,
        scopeId: A.dubai.id,
        lines: [
          { description: "Term 1 coaching", quantity: 12, unitMinor: 10_000 },
          { description: "Kit", quantity: 1, unitMinor: 5_000 },
        ],
        notes: "PO to follow",
      },
      { authData: A.finance },
    );
    expect(inv.kind).toBe("direct");
    // 125.000 AED before VAT + 5% = 131.250 AED (minor units, never a float).
    expect(inv.total).toEqual({ amountMinor: 131_250, currency: "AED" });
    expect(inv.amountDue.amountMinor).toBe(131_250);
    expect(inv.dueOn).toBe(addDays(today(), 45));
    const row = await commerce.adminInvoice({ id: inv.invoiceId }, { authData: A.finance });
    expect(row.payerName).toBe("Al Noor International School");
    expect(row.athleteId).toBeNull();
    const list = await commerce.schoolInvoices({ id: acc.id }, { authData: A.finance });
    expect(list.invoices.map((x) => x.invoiceId)).toEqual([inv.invoiceId]);
    expect(list.outstanding).toEqual({ amountMinor: 131_250, currency: "AED" });
  });

  it("a recorded transfer settles it and the account owes nothing", async () => {
    const acc = await saveAccount(A.finance);
    const inv = await invoiceSchool(A.finance, acc.id, 20_000);
    await commerce.recordInvoicePayment(
      {
        idempotencyKey: idem(),
        id: inv.invoiceId,
        method: "transfer",
        amountMinor: inv.total.amountMinor,
        reference: "BANK-REF-1",
      },
      { authData: A.finance },
    );
    const list = await commerce.schoolInvoices({ id: acc.id }, { authData: A.finance });
    expect(list.invoices[0]?.status).toBe("paid");
    expect(list.outstanding.amountMinor).toBe(0);
  });

  it("a purchase order is a hard cap: reaching it is fine, passing it issues nothing, a void gives it back", async () => {
    const acc = await saveAccount(A.finance);
    const po = await commerce.savePurchaseOrder(
      {
        idempotencyKey: idem(),
        id: acc.id,
        number: "PO-CAP-1",
        capMinor: 10_500,
        validFrom: addDays(today(), -10),
      },
      { authData: A.finance },
    );
    const first = await invoiceSchool(A.finance, acc.id, 10_000, { purchaseOrderId: po.id });
    expect(first.total.amountMinor).toBe(10_500);
    expect(first.purchaseOrderNumber).toBe("PO-CAP-1");
    await expect(
      invoiceSchool(A.finance, acc.id, 100, { purchaseOrderId: po.id }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    // The refused invoice left no trace on the account.
    expect(
      (await commerce.schoolInvoices({ id: acc.id }, { authData: A.finance })).invoices,
    ).toHaveLength(1);
    const [drawn] = (await commerce.adminPurchaseOrders({ id: acc.id }, { authData: A.finance }))
      .purchaseOrders;
    expect(drawn).toMatchObject({ drawnMinor: 10_500, remainingMinor: 0 });
    // The limit cannot fall below what is drawn.
    await expect(
      commerce.savePurchaseOrder(
        {
          idempotencyKey: idem(),
          id: acc.id,
          purchaseOrderId: po.id,
          number: "PO-CAP-1",
          capMinor: 5_000,
          validFrom: addDays(today(), -10),
        },
        { authData: A.finance },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await commerce.voidInvoices(
      { idempotencyKey: idem(), invoiceIds: [first.invoiceId], reason: "Issued twice" },
      { authData: A.finance },
    );
    const [back] = (await commerce.adminPurchaseOrders({ id: acc.id }, { authData: A.finance }))
      .purchaseOrders;
    expect(back).toMatchObject({ drawnMinor: 0, remainingMinor: 10_500 });
  });

  it("a closed or not yet valid purchase order is refused", async () => {
    const acc = await saveAccount(A.finance);
    const closed = await commerce.savePurchaseOrder(
      {
        idempotencyKey: idem(),
        id: acc.id,
        number: "PO-CLOSED",
        validFrom: addDays(today(), -10),
        status: "closed",
      },
      { authData: A.finance },
    );
    const later = await commerce.savePurchaseOrder(
      { idempotencyKey: idem(), id: acc.id, number: "PO-LATER", validFrom: addDays(today(), 30) },
      { authData: A.finance },
    );
    await expect(
      invoiceSchool(A.finance, acc.id, 1_000, { purchaseOrderId: closed.id }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      invoiceSchool(A.finance, acc.id, 1_000, { purchaseOrderId: later.id }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("an archived account, a branch in another currency and bad lines are refused", async () => {
    const acc = await saveAccount(A.finance);
    await expect(
      invoiceSchool(A.finance, acc.id, 1_000, { scopeId: A.riyadh.id }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(invoiceSchool(A.finance, acc.id, 0)).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await saveAccount(A.finance, {
      id: acc.id,
      legalName: acc.legalName,
      status: "archived",
      version: acc.version,
    });
    await expect(invoiceSchool(A.finance, acc.id, 1_000)).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("a Saudi school with a VAT number and an address gets a ZATCA standard (B2B) invoice naming it", async () => {
    const acc = await saveAccount(A.finance, {
      legalName: "Riyadh Schools Co",
      currency: "SAR",
      taxNumber: "300000000000003",
      address: {
        street: "King Fahd Road",
        buildingNumber: "1234",
        district: "Al Olaya",
        city: "Riyadh",
        postalCode: "12211",
        country: "sa",
      },
    });
    expect(acc.address?.country).toBe("SA");
    const inv = await invoiceSchool(A.finance, acc.id, 10_000, { scopeId: A.riyadh.id });
    expect(inv.total).toEqual({ amountMinor: 11_500, currency: "SAR" });
    const z = await commerce.zatcaPreview({ invoiceId: inv.invoiceId }, { authData: A.owner });
    expect(z.data?.kind).toBe("standard");
    expect(z.data?.buyer?.name).toBe("Riyadh Schools Co");
    expect(z.data?.buyer?.vatNumber).toBe("300000000000003");
  });

  it("a branch-only finance role and another academy see none of it", async () => {
    const acc = await saveAccount(A.finance);
    const branchOnly = authAs({
      tenantID: A.tenantId,
      grants: [grant("finance", A.dubai.path)],
      name: "Branch finance",
    });
    await expect(invoiceSchool(branchOnly, acc.id, 1_000)).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      commerce.schoolInvoices({ id: acc.id }, { authData: branchOnly }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.schoolInvoices({ id: acc.id }, { authData: B.finance }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(invoiceSchool(B.finance, acc.id, 1_000)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(invoiceSchool(A.family, acc.id, 1_000)).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});

describe("split charges", () => {
  it("quotes and issues: percent first, then fixed, the family pays the rest; one invoice per school", async () => {
    const pct = await saveAccount(A.finance, { legalName: "Split percent school" });
    const fixed = await saveAccount(A.finance, { legalName: "Split sponsor" });
    const day = addDays(today(), -1);
    await commerce.attachBillingAccountAthlete(
      {
        idempotencyKey: idem(),
        id: pct.id,
        athleteId: omar,
        splitKind: "percent",
        splitValue: 50,
        validFrom: day,
      },
      { authData: A.finance },
    );
    await commerce.attachBillingAccountAthlete(
      {
        idempotencyKey: idem(),
        id: fixed.id,
        athleteId: omar,
        splitKind: "fixed_minor",
        splitValue: 2_000,
        validFrom: day,
      },
      { authData: A.finance },
    );
    const payer = A.family.userID;
    const base = {
      description: "Spring camp",
      amountMinor: 10_000,
      currency: "AED",
      athletes: [
        { athleteId: omar, payerUserId: payer },
        { athleteId: layla, payerUserId: payer },
      ],
    };
    const quote = await commerce.quoteSchoolSplit(base, { authData: A.finance });
    const qOmar = quote.athletes.find((x) => x.athleteId === omar);
    expect(qOmar?.shares.map((s) => [s.accountId, s.share.amountMinor])).toEqual([
      [pct.id, 5_000],
      [fixed.id, 2_000],
    ]);
    expect(qOmar?.family.amountMinor).toBe(3_000);
    expect(quote.athletes.find((x) => x.athleteId === layla)?.family.amountMinor).toBe(10_000);
    expect(quote.family.amountMinor).toBe(13_000);

    const out = await commerce.issueSchoolSplitCharge(
      { idempotencyKey: idem(), ...base, scopeId: A.dubai.id },
      { authData: A.finance },
    );
    // VAT 5% on each part: 5,250 and 2,100 for the schools; 3,150 and 10,500 for the families.
    expect(out.schoolInvoices.map((x) => [x.accountId, x.total.amountMinor]).sort()).toEqual(
      [
        [fixed.id, 2_100],
        [pct.id, 5_250],
      ].sort(),
    );
    expect(out.familyInvoices.map((x) => [x.athleteId, x.total.amountMinor]).sort()).toEqual(
      [
        [layla, 10_500],
        [omar, 3_150],
      ].sort(),
    );
    const pctInvoices = await commerce.schoolInvoices({ id: pct.id }, { authData: A.finance });
    expect(pctInvoices.invoices[0]).toMatchObject({ kind: "split", athleteCount: 1 });
  });

  it("a family part with nobody to pay it issues nothing at all", async () => {
    const acc = await saveAccount(A.finance, { legalName: "Half school" });
    await commerce.attachBillingAccountAthlete(
      {
        idempotencyKey: idem(),
        id: acc.id,
        athleteId: layla,
        splitKind: "percent",
        splitValue: 40,
        validFrom: addDays(today(), -1),
      },
      { authData: A.finance },
    );
    await expect(
      commerce.issueSchoolSplitCharge(
        {
          idempotencyKey: idem(),
          description: "Kit",
          amountMinor: 5_000,
          currency: "AED",
          athletes: [{ athleteId: layla }],
          scopeId: A.dubai.id,
        },
        { authData: A.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    expect(
      (await commerce.schoolInvoices({ id: acc.id }, { authData: A.finance })).invoices,
    ).toEqual([]);
  });

  it("an athlete of another academy is refused", async () => {
    const other = await newAthlete(B.owner, "Zaid");
    await expect(
      commerce.quoteSchoolSplit(
        {
          description: "Camp",
          amountMinor: 1_000,
          currency: "AED",
          athletes: [{ athleteId: other }],
        },
        { authData: A.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
