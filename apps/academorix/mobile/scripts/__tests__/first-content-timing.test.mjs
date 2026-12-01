import { describe, expect, it } from "vitest";

import { parseTimings, summarize } from "../first-content-timing.mjs";

const XML = `<?xml version="1.0"?>
<testsuites><testsuite name="Test Suite" tests="4">
  <testcase id="01-coach-sign-in" name="timing setup — coach sign-in" classname="x" time="21.4" status="SUCCESS"/>
  <testcase id="02" name="first content — Today" classname="x" time="1.234" status="SUCCESS"/>
  <testcase id="03" name="first content — Roster" classname="x" time="2.5" status="SUCCESS"></testcase>
  <testcase id="06" name="first content — Home" classname="x" time="15.0" status="ERROR"><failure>Element not found</failure></testcase>
</testsuite></testsuites>`;

describe("parseTimings", () => {
  it("keeps only first-content flows, in ms, with their outcome", () => {
    expect(parseTimings(XML)).toEqual([
      { name: "first content — Today", ms: 1234, ok: true },
      { name: "first content — Roster", ms: 2500, ok: true },
      { name: "first content — Home", ms: 15000, ok: false },
    ]);
  });

  it("skips a case without a time", () => {
    expect(parseTimings('<testcase name="first content — Today"/>')).toEqual([]);
  });
});

describe("summarize", () => {
  it("warns above the budget and on a failed flow, not on a fast one", () => {
    const { markdown, warnings } = summarize(parseTimings(XML), 1500);
    expect(markdown).toContain("| Today | 1.23 s | ok |");
    expect(markdown).toContain("| Roster | 2.50 s | over budget |");
    expect(markdown).toContain("| Home | 15.00 s | failed |");
    expect(warnings).toEqual([
      "::warning::first content — Roster took 2.50 s (budget 1.5 s)",
      "::warning::first content — Home did not reach its first content",
    ]);
  });

  it("says so when no timing flow ran", () => {
    expect(summarize([]).markdown).toContain("no timing flows ran");
  });
});
