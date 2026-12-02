import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { WEEK_RANGE_DAYS, weekStartLocale } from "../week-model";

describe("weekStartLocale", () => {
  it("leaves the locale alone with no chosen day", () => {
    assert.equal(weekStartLocale("en-GB", null), "en-GB");
  });
  it("adds the first-day keyword", () => {
    assert.equal(weekStartLocale("ar-AE", "sat"), "ar-AE-u-fw-sat");
  });
  it("replaces an earlier day and keeps other keywords", () => {
    assert.equal(weekStartLocale("ar-AE-u-nu-latn-fw-sun", "mon"), "ar-AE-u-fw-mon-nu-latn");
  });
  it("reads enough days either side of the week", () => {
    assert.equal(WEEK_RANGE_DAYS, 11);
  });
});
