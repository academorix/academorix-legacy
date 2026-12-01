/**
 * Guardrail (money): `ldPrice` (src/functions/marketing/ld.function.ts, dependency-free on purpose, it keeps its own
 * list of three-decimal currencies) prints the schema.org decimal in the same exponent the money
 * function charges in (`currencyExponent` of `@academorix/domain`), for EVERY currency the price
 * book and the landing's price regions have. If the domain adds a three-decimal currency and `ld.ts`
 * does not follow, this test fails.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const D = "../../../../../packages/academorix/domain/src/core";
const { currencyExponent } = await import(`${D}/billing/billing.ts`);
const { PRICE_BOOK_VERSIONS, MARKET_CURRENCY, FOREIGN_CURRENCY } = await import(
  `${D}/billing/price-books.ts`
);
const { PRICE_CURRENCIES } =
  await import("../../src/constants/marketing/prices/currency.constant.ts");
const { ldPrice } = await import("../../src/functions/marketing/ld.function.ts");

/** Every currency a price book version authors, a market maps to, or the landing prices in. */
const CURRENCIES = [
  ...new Set([
    ...PRICE_BOOK_VERSIONS.flatMap((v) => Object.values(v.books).flatMap((b) => Object.keys(b))),
    ...Object.values(MARKET_CURRENCY),
    FOREIGN_CURRENCY,
    ...PRICE_CURRENCIES,
    "JOD",
  ]),
].sort();

/** The amount the money function charges, written from integer minor units with the exponent. */
const expected = (minor, exp) => {
  const unit = 10 ** exp;
  const whole = Math.floor(minor / unit);
  const frac = minor % unit;
  return frac === 0 ? `${whole}` : `${whole}.${String(frac).padStart(exp, "0")}`;
};

test("the price book has the currencies the landing prices in", () => {
  for (const c of PRICE_CURRENCIES) assert.ok(CURRENCIES.includes(c), c);
  assert.ok(CURRENCIES.length >= 7, CURRENCIES.join(","));
});

for (const currency of CURRENCIES) {
  test(`${currency}: ldPrice uses currencyExponent (${currencyExponent(currency)} decimals)`, () => {
    const exp = currencyExponent(currency);
    for (const minor of [0, 1, 5, 50, 99, 100, 999, 1000, 12345, 29000, 100000]) {
      assert.equal(ldPrice(minor, currency), expected(minor, exp), `${currency} ${minor}`);
    }
    // One whole unit and one minor unit: the exponent is the only thing that can differ.
    assert.equal(ldPrice(10 ** exp, currency), "1");
    assert.equal(ldPrice(1, currency), `0.${"0".repeat(exp - 1)}1`);
  });
}
