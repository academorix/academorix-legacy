import assert from "node:assert/strict";
import { test } from "node:test";

import {
  amountsText,
  amountText,
  dubaiDateTime,
  fromDubaiInput,
  minorAmountText,
  reasonOk,
  toDubaiInput,
  wireLanguage,
} from "../values.function.ts";

test("a datetime-local value is Dubai time (UTC+4) both ways", () => {
  assert.equal(toDubaiInput("2026-12-07T19:59:00.000Z"), "2026-12-07T23:59");
  assert.equal(fromDubaiInput("2026-12-07T23:59"), "2026-12-07T19:59:00.000Z");
  // Midnight Dubai on the 1st is the evening before in UTC.
  assert.equal(fromDubaiInput("2027-01-01T00:00"), "2026-12-31T20:00:00.000Z");
  assert.equal(toDubaiInput(fromDubaiInput("2026-11-24T00:00")), "2026-11-24T00:00");
});

test("an empty or malformed input is no date", () => {
  assert.equal(toDubaiInput(null), "");
  assert.equal(fromDubaiInput(""), null);
  assert.equal(fromDubaiInput("24 Nov"), null);
  assert.equal(fromDubaiInput("2026-13-45T99:99"), null);
});

test("a date reads in Dubai whatever the browser's zone", () => {
  assert.match(dubaiDateTime("2026-12-07T19:59:00.000Z", "en"), /23:59$/);
});

test("the reason is 10 to 500 characters once trimmed", () => {
  assert.equal(reasonOk("too short"), false);
  assert.equal(reasonOk("   ten chars!   "), true);
  assert.equal(reasonOk("x".repeat(500)), true);
  assert.equal(reasonOk("x".repeat(501)), false);
});

test("money is the endpoint's own string, in the Ops language when it has one", () => {
  const amount = {
    amountMinor: 24900,
    formatted: { en: "AED 249.00", ar: "249.00 د.إ", ru: "249,00 AED" },
  };
  assert.equal(amountText(amount, "en"), "AED 249.00");
  assert.equal(amountText(amount, "ar"), "249.00 د.إ");
  assert.equal(amountText(amount, "fr"), "AED 249.00");
  assert.equal(amountText(null, "en"), "—");
  assert.equal(amountsText({ AED: amount }, "en"), "AED 249.00");
  assert.equal(amountsText({ USD: amount }, "en"), "AED 249.00");
  assert.equal(amountsText(null, "en"), "—");
  assert.equal(wireLanguage("ru"), "ru");
  assert.equal(wireLanguage("en-XA"), "en");
});

test("a bare minor-unit amount always shows its currency and two decimals", () => {
  assert.equal(minorAmountText(34900, "AED", "en"), "AED 349.00");
  assert.equal(minorAmountText(4200, "USD", "en"), "USD 42.00");
  assert.equal(minorAmountText(5, "SAR", "en"), "SAR 0.05");
  assert.equal(minorAmountText(123456789, "AED", "ru"), "AED 1,234,567.89");
  assert.equal(minorAmountText(34900, "AED", "ar"), "349.00 AED");
  assert.equal(minorAmountText(-250, "AED", "en"), "AED -2.50");
});
