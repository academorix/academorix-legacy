import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cardBrandName,
  cardExpired,
  cardExpiry,
  invoiceStatusKey,
  invoiceTone,
} from "../academy-billing.ts";

/* ACA-2634: the card and invoice words on the Ops academy page. */

test("card brands print their own names; an unknown brand has none", () => {
  assert.equal(cardBrandName("visa"), "Visa");
  assert.equal(cardBrandName("amex"), "American Express");
  assert.equal(cardBrandName("mada"), "mada");
  assert.equal(cardBrandName("unknown"), null);
});

test("the expiry prints as MM/YY", () => {
  assert.equal(cardExpiry(8, 2028), "08/28");
  assert.equal(cardExpiry(12, 2030), "12/30");
  assert.equal(cardExpiry(1, 2100), "01/00");
});

test("a card is good through the last day of its month", () => {
  assert.equal(cardExpired(11, 2026, new Date("2026-11-30T23:59:00.000Z")), false);
  assert.equal(cardExpired(11, 2026, new Date("2026-12-01T00:00:00.000Z")), true);
  assert.equal(cardExpired(12, 2026, new Date("2026-12-31T12:00:00.000Z")), false);
  assert.equal(cardExpired(12, 2026, new Date("2027-01-01T00:00:00.000Z")), true);
});

test("invoice statuses: a word key and a tone each, anything else neutral", () => {
  assert.equal(invoiceStatusKey("paid"), "paid");
  assert.equal(invoiceStatusKey("draft"), "other");
  assert.equal(invoiceTone("paid"), "success");
  assert.equal(invoiceTone("open"), "warning");
  assert.equal(invoiceTone("uncollectible"), "danger");
  assert.equal(invoiceTone("void"), "default");
  assert.equal(invoiceTone("weird"), "default");
});
