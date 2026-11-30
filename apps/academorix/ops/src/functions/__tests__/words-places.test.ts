import assert from "node:assert/strict";
import { test } from "node:test";

import { placeOf, placesOf } from "../words-places.function.ts";

test("a source file maps to the place an operator reads", () => {
  assert.equal(placeOf("booking-forms/trial-start"), "trial");
  assert.equal(placeOf("booking/register"), "register");
  assert.equal(placeOf("booking-forms/details-form"), "booking_form");
  assert.equal(placeOf("sections/gallery"), "gallery");
  assert.equal(placeOf("email/family"), "email");
  assert.equal(placeOf("lib/seo"), "seo");
  assert.equal(placeOf("something/new"), "site");
});

test("several files of one place show once, in first-seen order", () => {
  assert.deepEqual(placesOf(["booking-forms/trial", "booking/trial", "booking/parts"]), [
    "trial",
    "booking_form",
  ]);
  assert.deepEqual(placesOf([]), []);
});
