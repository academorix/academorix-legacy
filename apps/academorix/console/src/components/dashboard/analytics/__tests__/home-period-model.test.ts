/*
 * The Home head's period picker (ACA-2679): "This term" is the default and changes nothing; the
 * shorter looks narrow the charts' own periods and never widen them; unknown input is the term;
 * and the picker is wired in the head with the lime New button, with Raise a concern out of it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  DEFAULT_HOME_PERIOD,
  HOME_PERIOD_IDS,
  periodMonths,
  periodWeeks,
  readHomePeriod,
} from "../home-period-model.ts";

describe("period picker", () => {
  it("opens on the term, which leaves each chart's own period alone", () => {
    assert.equal(DEFAULT_HOME_PERIOD, "term");
    assert.equal(HOME_PERIOD_IDS[0], DEFAULT_HOME_PERIOD);
    for (const w of ["4", "8", "12"] as const) assert.equal(periodWeeks("term", w), w);
    for (const m of ["3", "6"] as const) assert.equal(periodMonths("term", m), m);
  });

  it("narrows the attendance weeks and the revenue months", () => {
    assert.equal(periodWeeks("eightWeeks", "12"), "8");
    assert.equal(periodWeeks("fourWeeks", "12"), "4");
    assert.equal(periodMonths("eightWeeks", "6"), "3");
    assert.equal(periodMonths("fourWeeks", "6"), "3");
  });

  it("never widens what a chart was set to", () => {
    assert.equal(periodWeeks("eightWeeks", "4"), "4");
    assert.equal(periodWeeks("fourWeeks", "4"), "4");
    assert.equal(periodMonths("fourWeeks", "3"), "3");
  });

  it("reads anything unknown as the term", () => {
    assert.equal(readHomePeriod("fourWeeks"), "fourWeeks");
    assert.equal(readHomePeriod("year"), "term");
    assert.equal(readHomePeriod(undefined), "term");
    assert.equal(readHomePeriod(4), "term");
  });
});

describe("where the head's controls sit", () => {
  const dashboard = readFileSync(new URL("../academy-dashboard.tsx", import.meta.url), "utf8");
  const header = dashboard.slice(dashboard.indexOf("header={(customize)"));
  const head = header.slice(header.indexOf("<PageHeader"), header.indexOf("<BranchSegment />"));

  it("puts the period picker and the lime New in the page head", () => {
    assert.match(head, /<HomePeriodPicker/);
    assert.match(head, /<HeadNewButton \/>/);
  });

  it("moves Raise a concern out of the page head, onto the strip's row", () => {
    assert.doesNotMatch(head, /RaiseConcernAction/);
    assert.ok(header.indexOf("<RaiseConcernAction") < header.indexOf("<PageHeader"));
    assert.ok(header.indexOf("<RaiseConcernAction") > header.indexOf("<LiveStrip />"));
  });

  it("applies the picker to the attendance and revenue charts", () => {
    assert.match(dashboard, /periodWeeks\(period, c\.period as Weeks\)/);
    assert.match(dashboard, /periodMonths\(period, c\.period as Months\)/);
  });

  it("makes New the head's one accent button", () => {
    const menu = readFileSync(
      new URL("../../../platform/shell/rail/new-menu.tsx", import.meta.url),
      "utf8",
    );
    const button = menu.slice(menu.indexOf("export function HeadNewButton"));
    assert.match(button, /variant="primary"/);
    assert.match(button, /data-testid="home-new"/);
  });
});
