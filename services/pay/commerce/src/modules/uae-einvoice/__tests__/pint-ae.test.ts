import { beforeEach, describe, expect, it } from "vitest";

import { fakeAsp } from "../functions/fake-asp.function";
import {
  buildPintAe,
  checkPintAe,
  minorToAmount,
  pintAeTotals,
  transactionFlagCode,
  vatOf,
  type PintAeInvoice,
} from "../functions/pint-ae.function";

/*
 * UAE e-invoicing (ACA-28), offline: the PINT AE builder's checks, integer totals and XML, and the
 * fake Accredited Service Provider. Pure: no Encore client, no database, no network, no secret.
 */

const SELLER_TRN = "100123456700003";

const base = (): PintAeInvoice => ({
  type: "invoice",
  number: "INV-2026-0001",
  uuid: "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e",
  issueDate: "2026-12-01",
  dueDate: "2026-12-15",
  currency: "AED",
  seller: {
    name: "Elite Sports Academy LLC",
    trn: SELLER_TRN,
    address: { street: "Al Wasl Rd", city: "Dubai", country: "AE", emirate: "DXB" },
  },
  buyer: {
    name: "Gulf Schools FZ-LLC",
    trn: "100987654300003",
    address: { street: "Corniche Rd", city: "Abu Dhabi", country: "AE", emirate: "AUH" },
  },
  lines: [
    {
      id: "1",
      name: "Term fee",
      quantity: 3,
      unitPriceMinor: 100_00,
      netMinor: 270_00,
      vatCategory: "S",
      vatRateBp: 500,
    },
    {
      id: "2",
      name: "Kit",
      quantity: 1,
      unitPriceMinor: 33_33,
      netMinor: 33_33,
      vatCategory: "S",
      vatRateBp: 500,
    },
    {
      id: "3",
      name: "Exported coaching",
      quantity: 1,
      unitPriceMinor: 50_00,
      netMinor: 50_00,
      vatCategory: "Z",
      vatRateBp: 0,
    },
  ],
});

describe("PINT AE totals", () => {
  it("rounds VAT half up per category on summed nets, in integers", () => {
    expect(vatOf(303_33, 500)).toBe(15_17); // 1516.65 fils → 1517
    expect(vatOf(-303_33, 500)).toBe(-15_17);
    const t = pintAeTotals(base());
    expect(t.lineTotalMinor).toBe(353_33);
    expect(t.vatMinor).toBe(15_17);
    expect(t.taxInclusiveMinor).toBe(368_50);
    expect(t.payableMinor).toBe(368_50);
    expect(t.subtotals).toEqual([
      { category: "S", rateBp: 500, taxableMinor: 303_33, vatMinor: 15_17 },
      { category: "Z", rateBp: 0, taxableMinor: 50_00, vatMinor: 0 },
    ]);
  });

  it("formats minor units without floats", () => {
    expect(minorToAmount(5)).toBe("0.05");
    expect(minorToAmount(368_50)).toBe("368.50");
    expect(minorToAmount(-1_00)).toBe("-1.00");
  });
});

describe("PINT AE checks", () => {
  it("passes a well-formed invoice", () => {
    expect(checkPintAe(base())).toEqual([]);
  });

  it("refuses a bad TRN, a missing emirate, a wrong rate and float money", () => {
    const inv = base();
    inv.seller.trn = "12345";
    inv.buyer.address.emirate = null;
    inv.lines[0]!.vatRateBp = 1500;
    inv.lines[1]!.netMinor = 33.5;
    expect(checkPintAe(inv)).toEqual(
      expect.arrayContaining([
        "seller_trn_invalid",
        "emirate_missing",
        "vat_rate_invalid",
        "amount_not_integer",
      ]),
    );
  });

  it("needs the AED VAT total for a foreign-currency invoice and a reference on a credit note", () => {
    const usd = { ...base(), currency: "USD" };
    expect(checkPintAe(usd)).toContain("aed_vat_missing");
    const credit: PintAeInvoice = { ...base(), type: "credit_note" };
    expect(checkPintAe(credit)).toContain("credit_reference_missing");
  });
});

describe("PINT AE XML", () => {
  it("writes the PINT AE customisation, the type code flags and the integer totals", () => {
    const r = buildPintAe({ ...base(), transactionFlags: { export: true } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { xml, sha256 } = r.document;
    expect(xml).toContain(
      "<cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>",
    );
    expect(xml).toContain('<cbc:InvoiceTypeCode name="00000001">380</cbc:InvoiceTypeCode>');
    expect(xml).toContain('<cbc:EndpointID schemeID="0235">1001234567</cbc:EndpointID>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="AED">368.50</cbc:PayableAmount>');
    expect(xml).toContain('<cbc:Amount currencyID="AED">30.00</cbc:Amount>'); // line 1 discount
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("writes a credit note as a UBL CreditNote referencing the invoice", () => {
    const r = buildPintAe({
      ...base(),
      type: "credit_note",
      billingReference: { number: "INV-2026-0001", issueDate: "2026-12-01" },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.document.xml).toContain("<CreditNote ");
    expect(r.document.xml).toContain(">381</cbc:CreditNoteTypeCode>");
    expect(r.document.xml).toContain("<cac:InvoiceDocumentReference><cbc:ID>INV-2026-0001");
  });

  it("encodes the transaction flags in order", () => {
    expect(transactionFlagCode(undefined)).toBe("00000000");
    expect(transactionFlagCode({ freeZone: true, eCommerce: true })).toBe("10000010");
  });
});

describe("fake ASP", () => {
  beforeEach(() => fakeAsp.reset());

  const submission = () => {
    const r = buildPintAe(base());
    if (!r.ok) throw new Error(r.issues.join(","));
    return {
      documentUuid: base().uuid,
      sellerTrn: SELLER_TRN,
      sha256: r.document.sha256,
      xml: r.document.xml,
    };
  };

  it("accepts once per document and walks the status to reported", async () => {
    const first = await fakeAsp.submit(submission());
    const again = await fakeAsp.submit(submission());
    expect(first.outcome).toBe("accepted");
    if (first.outcome !== "accepted" || again.outcome !== "accepted") return;
    expect(again.submissionId).toBe(first.submissionId);
    expect((await fakeAsp.status(first.submissionId)).status).toBe("delivered");
    expect((await fakeAsp.status(first.submissionId)).status).toBe("reported");
    expect((await fakeAsp.status("nope")).status).toBe("unknown");
  });

  it("rejects tampered bytes and answers an injected outage", async () => {
    const tampered = { ...submission(), xml: submission().xml.replace("368.50", "1.00") };
    const r = await fakeAsp.submit(tampered);
    expect(r.outcome).toBe("rejected");
    fakeAsp.failNext(1, 503);
    expect(await fakeAsp.submit(submission())).toEqual({ outcome: "unavailable", httpStatus: 503 });
  });
});
