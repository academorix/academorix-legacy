import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  firstNameOf,
  OPEN_REASON_CHOICES,
  OPEN_REASON_KEYS,
  openRequest,
  openStepMissing,
} from "../document-open-model";

/* ACA-3225: the console's reason step before a child's document opens. */

describe("document open reason step", () => {
  it("offers the board's three choices in its order, each with words", () => {
    assert.deepEqual([...OPEN_REASON_CHOICES], ["checking_upload", "family_asked", "other"]);
    for (const r of OPEN_REASON_CHOICES) assert.match(OPEN_REASON_KEYS[r], /^console\.documents\./);
  });

  it("asks for a choice first, then words for Other", () => {
    assert.equal(openStepMissing(null, ""), "reason");
    assert.equal(openStepMissing("browsing", ""), "reason");
    assert.equal(openStepMissing("other", "  "), "note");
    assert.equal(openStepMissing("other", "Coach asked"), null);
    assert.equal(openStepMissing("checking_upload", ""), null);
    assert.equal(openStepMissing("family_asked", "ignored"), null);
  });

  it("sends the note only with Other, trimmed", () => {
    assert.deepEqual(openRequest("checking_upload", "words"), { reason: "checking_upload" });
    assert.deepEqual(openRequest("other", "  the coach asked  "), {
      reason: "other",
      note: "the coach asked",
    });
    assert.deepEqual(openRequest("other", "   "), { reason: "other" });
  });

  it("names the child by first name", () => {
    assert.equal(firstNameOf("Hana Suzuki"), "Hana");
    assert.equal(firstNameOf("  Lina  "), "Lina");
  });
});
