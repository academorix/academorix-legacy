import assert from "node:assert/strict";
import { test } from "node:test";

import { creditAmountMinor } from "../credit-amount.function.ts";

test("a plain amount is whole minor units in the currency's own digits", () => {
  assert.equal(creditAmountMinor("50", "AED"), 5000);
  assert.equal(creditAmountMinor("12.5", "AED"), 1250);
  assert.equal(creditAmountMinor("12,50", "AED"), 1250);
  assert.equal(creditAmountMinor("1.250", "KWD"), 1250);
});

test("no float scaling: a third decimal is refused, never rounded", () => {
  // Number("1.005") * 100 is 100.49999999999999: the old reading rounded it to 100.
  assert.equal(creditAmountMinor("1.005", "AED"), null);
  assert.equal(creditAmountMinor("0.0001", "KWD"), null);
});

test("thousands marks: 1,500 is 1500.00 in a two-decimal currency, refused in a three-decimal one", () => {
  assert.equal(creditAmountMinor("1,500", "AED"), 150000);
  assert.equal(creditAmountMinor("1,250.50", "AED"), 125050);
  assert.equal(creditAmountMinor("1,500", "BHD"), null);
  assert.equal(creditAmountMinor("1,500.000", "BHD"), 1500000);
});

test("zero, empty, signs, letters and exponents are not a credit", () => {
  for (const text of ["", "0", "0.00", "-5", "+5", "abc", "1e3", "5 AED"]) {
    assert.equal(creditAmountMinor(text, "AED"), null, text);
  }
});

test("without a currency there is no amount", () => {
  assert.equal(creditAmountMinor("50", null), null);
});

test("a number past the safe integers is refused", () => {
  assert.equal(creditAmountMinor("90071992547409.92", "AED"), null);
});

test("the tenant dialog's confirm names the amount as read, from integer minor units (ACA-1141)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../screens/tenant-detail.tsx", import.meta.url), "utf8");
  // The amount the request carries is the one the shared parser read, nothing else.
  assert.match(src, /const amountMinor = creditAmountMinor\(amount, currency\);/);
  assert.match(src, /amountMinor: amountMinor!/);
  // The confirm button prints that same amount with its currency through the money formatter.
  assert.match(src, /kind === "credit" && amountMinor && currency/);
  assert.match(
    src,
    /t\("ops\.detail\.dialog\.credit\.confirmAmount", \{\s*amount: format\.money\(\{ amountMinor, currency \}\),/,
  );
});
