import assert from "node:assert/strict";
import { test } from "node:test";

import {
  declinedReasonOf,
  isUsablePosition,
  navigateUrl,
  placeOfPosition,
  readPlaceOnce,
} from "./device-place.ts";

const at = (latitude: number, longitude: number, accuracy: number) => ({
  coords: { latitude, longitude, accuracy },
});

test("a browser position becomes the contract's place: longitude first, the accuracy in whole metres", () => {
  assert.deepEqual(placeOfPosition(at(25.2, 55.3, 11.6)), { at: [55.3, 25.2], accuracyM: 12 });
  // Never below one metre, and a nonsense accuracy is one metre rather than NaN.
  assert.equal(placeOfPosition(at(25.2, 55.3, 0)).accuracyM, 1);
  assert.equal(placeOfPosition(at(25.2, 55.3, Number.NaN)).accuracyM, 1);
});

test("a position that is not one is read as no place", () => {
  assert.equal(isUsablePosition(at(25.2, 55.3, 8)), true);
  assert.equal(isUsablePosition(at(91, 55.3, 8)), false);
  assert.equal(isUsablePosition(at(25.2, 181, 8)), false);
  assert.equal(isUsablePosition(at(Number.NaN, 55.3, 8)), false);
  assert.equal(isUsablePosition(at(25.2, 55.3, -1)), false);
});

test("a refusal of the position call stands for a reason the stamp keeps", () => {
  assert.equal(declinedReasonOf(1), "permission_refused");
  assert.equal(declinedReasonOf(2), "no_signal");
  assert.equal(declinedReasonOf(3), "no_signal");
  assert.equal(declinedReasonOf(undefined), "other");
  assert.equal(declinedReasonOf(99), "other");
});

test("with no position service the reading says so and nothing throws", async () => {
  // Node has no `navigator.geolocation`: the answer is a reading that says why, never an exception.
  assert.deepEqual(await readPlaceOnce(), { kind: "declined", reason: "other" });
});

test("Navigate opens a map at the place, latitude first in the address", () => {
  assert.equal(
    navigateUrl([55.3, 25.2]),
    "https://www.google.com/maps/dir/?api=1&destination=25.2,55.3",
  );
});
