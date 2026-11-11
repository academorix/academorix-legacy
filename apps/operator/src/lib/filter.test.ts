import assert from "node:assert/strict";
import { test } from "node:test";

import { distinctSorted, matchesAcademy, matchesPlan, matchesText, segmentOf } from "./filter.ts";

test("plan filter: all, none (no plan record) or one plan id", () => {
  assert.equal(matchesPlan(null, "all"), true);
  assert.equal(matchesPlan(null, "none"), true);
  assert.equal(matchesPlan("pro", "none"), false);
  assert.equal(matchesPlan("pro", "pro"), true);
  assert.equal(matchesPlan("starter", "pro"), false);
});

test("distinctSorted drops empties and repeats", () => {
  assert.deepEqual(distinctSorted(["b", "a", "b", null, "", undefined]), ["a", "b"]);
});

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
