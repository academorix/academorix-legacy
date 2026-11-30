import { describe, expect, it } from "vitest";

import { accountState } from "../services/stripe.service";

/*
 * Stripe requirement VALUES never leave Stripe through us (ACA-2444): the one seam where a Stripe
 * Account object becomes our state (`accountState`, used by the status refresh and the verified
 * webhook) keeps the ids, the flags and the NAMES of the "currently due" requirements. Whatever
 * the account carries — a representative's id number, a tax id, a bank account, the reason text
 * of a requirement error — is dropped there, so it can't reach a table, the Ops board, a log line,
 * analytics or a notification downstream.
 */

const VALUES = [
  "784-1990-1234567-1",
  "100123456700003",
  "AE070331234567890123456",
  "Jane Representative",
  "1990-05-14",
  "Al Wasl Road 12",
  "The document is blurry; the name does not match",
];

const account = {
  id: "acct_test123",
  charges_enabled: false,
  payouts_enabled: false,
  details_submitted: true,
  requirements: {
    currently_due: ["representative.verification.document", "company.tax_id", "external_account"],
    eventually_due: ["company.address.line1"],
    errors: [
      {
        requirement: "representative.verification.document",
        code: "verification_document_name_mismatch",
        reason: VALUES[6],
      },
    ],
  },
  individual: {
    id_number: VALUES[0],
    first_name: "Jane",
    last_name: "Representative",
    dob: { day: 14, month: 5, year: 1990 },
  },
  company: { tax_id: VALUES[1], name: VALUES[3], address: { line1: VALUES[5] } },
  external_accounts: { data: [{ object: "bank_account", account_number: VALUES[2] }] },
};

describe("Stripe Connect requirements", () => {
  it("keep the requirement names and the flags only, never a value", () => {
    const s = accountState(account as Parameters<typeof accountState>[0]);
    expect(s).toEqual({
      id: "acct_test123",
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: true,
      currentlyDue: ["representative.verification.document", "company.tax_id", "external_account"],
    });
    const out = JSON.stringify(s);
    for (const v of [...VALUES, "1990", "Jane"]) expect(out).not.toContain(v);
  });

  it("a key list is bounded (50), and a missing list is empty", () => {
    const many = Array.from({ length: 80 }, (_, i) => `company.field_${i}`);
    expect(
      accountState({ id: "acct_1", requirements: { currently_due: many } }).currentlyDue,
    ).toHaveLength(50);
    expect(accountState({ id: "acct_1", requirements: null }).currentlyDue).toEqual([]);
  });
});
