import assert from "node:assert/strict";
import { test } from "node:test";

import { matchesAcademy, matchesText, segmentOf } from "./filter.ts";

test("matchesText finds any field, ignoring case and accents; empty matches all", () => {
  assert.equal(matchesText("", "a"), true);
  assert.equal(matchesText("cafe", null, "Café Club"), true);
  assert.equal(matchesText("zzz", "abc", undefined), false);
});

const academy = { name: "Étoile Academy", slug: "etoile-fc" };

test("an empty search matches every academy", () => {
  assert.equal(matchesAcademy("  ", academy), true);
});

test("matches name or address, ignoring case and accents", () => {
  assert.equal(matchesAcademy("etoile", academy), true);
  assert.equal(matchesAcademy("FC", academy), true);
  assert.equal(matchesAcademy("kouta", academy), false);
});

test("segment: suspension wins, then setup, then unpaid billing, then the plan status", () => {
  assert.equal(segmentOf({ status: "suspended", planStatus: "active" }, "past_due"), "suspended");
  assert.equal(segmentOf({ status: "setup", planStatus: "trialing" }, null), "setup");
  assert.equal(segmentOf({ status: "active", planStatus: "active" }, "past_due"), "pastDue");
  assert.equal(segmentOf({ status: "active", planStatus: "trialing" }, null), "trial");
  assert.equal(segmentOf({ status: "active", planStatus: "read_only" }, null), "readOnly");
  assert.equal(segmentOf({ status: "active", planStatus: "active" }, "active"), "active");
});
