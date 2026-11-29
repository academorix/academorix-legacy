import { withTenant } from "@academorix/db";
import { localDateIn, timezoneForCountry } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { csvCell, decimalOf, taxDocumentsCsv } from "../actions/tax-export";
import { makeWorld, type World } from "../../../__tests__/test-world";

describe("the accountant CSV (money audit D-L7)", () => {
  it("amounts are decimals in the currency's own exponent; credit notes are negative", () => {
    expect(decimalOf(52_500, "AED")).toBe("525.00");
    expect(decimalOf(-5, "AED")).toBe("-0.05");
    expect(decimalOf(13_570, "BHD")).toBe("13.570");
    expect(decimalOf(1_000, "JPY")).toBe("1000");
  });

  it("neutralises spreadsheet formulas and quotes commas", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell("+971 50")).toBe("'+971 50");
    expect(csvCell("-12.50")).toBe("-12.50"); // a number stays a number
    expect(csvCell("Khalid, Parent")).toBe('"Khalid, Parent"');
  });

  it("one row per document with the linked document", () => {
    const csv = taxDocumentsCsv([
      {
        number: "INV-00001",
        type: "invoice",
        date: "2026-11-01",
        payer: "Khalid Parent",
        currency: "AED",
        netMinor: 50_000,
        rateBps: 500,
        taxMinor: 2_500,
        totalMinor: 52_500,
        status: "paid",
        linked: "CN-00001",
      },
    ]);
    expect(csv.split("\n")[0]).toBe(
      "Number,Type,Date,Payer,Currency,Net,VAT rate %,VAT,Total,Status,Linked document",
    );
    expect(csv.split("\n")[1]).toBe(
      "INV-00001,Invoice,2026-11-01,Khalid Parent,AED,500.00,5,25.00,525.00,paid,CN-00001",
    );
  });
});

describe("the export endpoint", () => {
  let W: World;
  beforeAll(async () => {
    W = await makeWorld("txe");
  });

  it("finance.manage only; validates the period", async () => {
    // The issuer's local day (Asia/Dubai), not UTC's: from 20:00 UTC they differ.
    const day = localDateIn(new Date(), timezoneForCountry("AE"));
    await expect(
      commerce.exportTaxDocuments(
        { idempotencyKey: idem(), from: day, to: day },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.exportTaxDocuments(
        { idempotencyKey: idem(), from: "2026-02-01", to: "2026-01-01" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const r = await commerce.exportTaxDocuments(
      { idempotencyKey: idem(), from: "2020-01-01", to: "2020-01-31" },
      { authData: W.finance },
    );
    expect(r).toMatchObject({ rows: 0, contentType: "text/csv; charset=utf-8" });
    expect(r.content.startsWith("Number,Type,Date")).toBe(true);
  });

  it("a void invoice goes out at zero; no file or payer name is kept in the idempotency record", async () => {
    const kit = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Export kit",
        description: "x",
        priceMinor: 10_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: kit.id, quantity: 1 }],
        submit: true,
      },
      { authData: W.owner },
    );
    await commerce.transitionOrders(
      { idempotencyKey: idem(), orderIds: [o.id], to: "cancelled" },
      { authData: W.owner },
    );
    // The issuer's local day (Asia/Dubai), not UTC's: from 20:00 UTC they differ.
    const day = localDateIn(new Date(), timezoneForCountry("AE"));
    const key = idem();
    const r = await commerce.exportTaxDocuments(
      { idempotencyKey: key, from: day, to: day },
      { authData: W.finance },
    );
    const line = r.content.split("\n").find((l) => l.startsWith(o.invoice!.number))!;
    expect(line).toMatch(/,0\.00,5,0\.00,0\.00,void,/);
    const stored = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ response: string }[]>(
        `SELECT response::text AS response FROM financial_idempotency WHERE op = 'exportTaxDocuments' AND key = ?`,
        [key],
      ),
    );
    expect(stored[0]!.response).not.toContain("Number,Type");
    expect(stored[0]!.response).not.toContain(o.invoice!.number);
    // A replay of the same key still answers a file.
    const again = await commerce.exportTaxDocuments(
      { idempotencyKey: key, from: day, to: day },
      { authData: W.finance },
    );
    expect(again.content).toContain(o.invoice!.number);
  });
});
