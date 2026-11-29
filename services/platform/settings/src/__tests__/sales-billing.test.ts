import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { installTestDefinitions, provisionAcademy } from "./test-fixtures";

/*
 * Sales & billing v1.0 keys (settings audit 2026-10-18, slice 1): today's defaults (VAT-inclusive
 * display is the one owner-set change), validators, branch overrides and per-branch prefixes.
 */

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;
let B: Academy;

const entry = async (a: Academy, key: string, scope = "tenant") =>
  (await settings.effective({ scope }, { authData: a.owner })).entries.find((e) => e.key === key)!;

const put = (a: Academy, key: string, value: unknown, scope = "tenant") =>
  settings.putValue({ idempotencyKey: idem(), scope, key, value }, { authData: a.owner });

beforeAll(async () => {
  installTestDefinitions();
  A = await provisionAcademy("sba");
  B = await provisionAcademy("sbb");
});

describe("sales & billing settings", () => {
  it("default to today's behaviour, with VAT-inclusive display", async () => {
    const expected: Record<string, unknown> = {
      "invoicing.numbering.invoicePrefix": "INV",
      "invoicing.numbering.creditNotePrefix": "CN",
      "invoicing.numbering.orderPrefix": "ORD",
      "invoicing.numbering.receiptPrefix": "RCT",
      "invoicing.numbering.sequence": "tenant",
      "invoicing.dueDays": 7,
      "invoicing.lateFee.mode": "off",
      "tax.priceEntry": "net",
      "tax.display.prices": "inclusive",
      "tax.showTaxNumber": true,
      "tax.rounding": "line",
      "currency.default": "AED",
      "payments.cash.roundingMinor": 0,
      "refunds.requestWindowDays": 0,
      "memberships.cancel.effective": "periodEnd",
      "documents.pdf.footerText": {},
      "emails.finance.copyTo": [],
      "emails.finance.attachPdf": true,
    };
    for (const [key, value] of Object.entries(expected))
      expect((await entry(A, key)).value, key).toEqual(value);
    expect((await entry(A, "payments.methods")).value).toHaveLength(7);
  });

  it("refuse bad prefixes, currencies, texts, methods and addresses", async () => {
    const bad: [string, unknown][] = [
      ["invoicing.numbering.invoicePrefix", "inv"],
      ["invoicing.numbering.invoicePrefix", "TOOLONGX"],
      ["currency.default", "aed"],
      ["documents.pdf.footerText", { fr: "Merci" }],
      ["payments.methods", []],
      ["payments.methods", ["cheque"]],
      ["emails.finance.copyTo", ["not-an-address"]],
      ["emails.finance.copyTo", ["a@x.ae", "A@x.ae"]],
      ["invoicing.lateFee.percentBps", 10_001],
    ];
    for (const [key, value] of bad)
      await expect(put(A, key, value), key).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a branch overrides the academy where the key allows it", async () => {
    await put(A, "payments.methods", ["card", "applePay"], `node:${A.branch.id}`);
    expect((await entry(A, "payments.methods", `node:${A.team.id}`)).value).toEqual([
      "card",
      "applePay",
    ]);
    await expect(
      put(A, "invoicing.numbering.sequence", "node", `node:${A.branch.id}`),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("keeps document prefixes distinct across branches", async () => {
    // a branch may not repeat the prefix it inherits
    await expect(
      put(A, "invoicing.numbering.invoicePrefix", "INV", `node:${A.branch.id}`),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await put(A, "invoicing.numbering.invoicePrefix", "NTH", `node:${A.branch.id}`);
    // nor another branch's, nor may the academy take a branch's
    await expect(
      put(A, "invoicing.numbering.invoicePrefix", "NTH", `node:${A.team.id}`),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(put(A, "invoicing.numbering.invoicePrefix", "NTH")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    // nor a team take the academy's unstored default under a branch that has its own
    await expect(
      put(A, "invoicing.numbering.invoicePrefix", "INV", `node:${A.team.id}`),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    // another academy is unaffected
    await put(B, "invoicing.numbering.invoicePrefix", "NTH");
    expect((await entry(B, "invoicing.numbering.invoicePrefix")).value).toBe("NTH");
    expect((await entry(A, "invoicing.numbering.invoicePrefix")).value).toBe("INV");
  });
});
