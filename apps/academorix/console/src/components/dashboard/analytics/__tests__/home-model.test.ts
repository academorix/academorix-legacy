/*
 * The academy overview against HomeHero and DashOwner (ACA-2646): the Assistant brief's sentences
 * and actions from the page's figures, the live strip's "on site now", when the branch segment is
 * a segment, and that the parts are wired where the boards draw them ("Ready for your yes" in the
 * Today slot, the brief first in every starting layout, the strip above the head).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  branchSegmentFits,
  briefActions,
  briefLines,
  onSiteNow,
  type BriefInput,
} from "../home-model.ts";

const overdue = {
  now: 337500,
  before: 157500,
  nowText: "AED 3,375.00",
  beforeText: "AED 1,575.00",
};
const figures: BriefInput = { athletes: 412, attendance: "93%", overdue, registrations: 42 };
const keys = (i: BriefInput) => briefLines(i).map((l) => l.key);

describe("Assistant brief", () => {
  it("says where the academy stands, what moved in money and the new families", () => {
    assert.deepEqual(briefLines(figures), [
      {
        key: "console.home.brief.athletesAttendance",
        values: { count: 412, attendance: "93%" },
      },
      {
        key: "console.home.brief.overdueUp",
        values: { amount: "AED 3,375.00", before: "AED 1,575.00" },
      },
      { key: "console.home.brief.registrations", values: { count: 42 } },
    ]);
  });

  it("says when overdue money fell, held or is nothing", () => {
    const fell = { ...figures, overdue: { ...overdue, now: 100000, nowText: "AED 1,000.00" } };
    assert.equal(keys(fell)[1], "console.home.brief.overdueDown");
    const held = { ...figures, overdue: { ...overdue, before: 337500 } };
    assert.equal(keys(held)[1], "console.home.brief.overdue");
    const first = { ...figures, overdue: { ...overdue, before: null, beforeText: null } };
    assert.equal(keys(first)[1], "console.home.brief.overdue");
    const none = { ...figures, overdue: { ...overdue, now: 0, nowText: "AED 0.00" } };
    assert.equal(keys(none)[1], "console.home.brief.overdueNone");
  });

  it("leaves money out for someone without money access, and attendance when none is recorded", () => {
    assert.deepEqual(keys({ ...figures, overdue: null, attendance: null }), [
      "console.home.brief.athletes",
      "console.home.brief.registrations",
    ]);
  });

  it("says 'no figures yet' when the academy has none, never a zero", () => {
    assert.deepEqual(keys({ athletes: null, attendance: null, overdue: null, registrations: 0 }), [
      "console.home.brief.nothingYet",
    ]);
  });

  it("offers at most three things to prepare, reminders first while money is overdue", () => {
    assert.deepEqual(briefActions(figures, { finance: true }), [
      "reminders",
      "collections",
      "attendance",
    ]);
    const none = { ...figures, overdue: { ...overdue, now: 0 } };
    assert.deepEqual(briefActions(none, { finance: true }), ["collections", "attendance"]);
    assert.deepEqual(briefActions(figures, { finance: false }), ["attendance"]);
  });
});

describe("live strip", () => {
  it("counts athletes checked in and not picked up, plus visitors", () => {
    assert.equal(onSiteNow({ checkedIn: 60, pickedUp: 4, visitorsOnSite: 8 }), 64);
    assert.equal(onSiteNow({ checkedIn: 2, pickedUp: 5, visitorsOnSite: 0 }), 0);
  });
});

describe("branch segment", () => {
  it("is a segment of two to four parts only", () => {
    assert.equal(branchSegmentFits(0), false);
    assert.equal(branchSegmentFits(1), false);
    assert.equal(branchSegmentFits(2), true);
    assert.equal(branchSegmentFits(3), true);
    assert.equal(branchSegmentFits(4), false);
  });
});

describe("where the parts sit", () => {
  const dashboard = readFileSync(new URL("../academy-dashboard.tsx", import.meta.url), "utf8");
  const parts = readFileSync(new URL("../home-parts.tsx", import.meta.url), "utf8");
  const today = readFileSync(new URL("../../assistant/today-queue.tsx", import.meta.url), "utf8");

  it("puts the brief first in every starting layout", () => {
    for (const name of ["DEFAULT_LAYOUT", "OWNER_LAYOUT", "BRANCH_MANAGER_LAYOUT"])
      assert.match(
        dashboard,
        new RegExp(`const ${name}[^=]*= \\[\\s*\\{ id: "academy\\.brief", span: 3 \\}`),
        name,
      );
  });

  it("draws the live strip above the page head and the branch segment under it", () => {
    const header = dashboard.slice(dashboard.indexOf("header={(customize)"));
    assert.ok(header.indexOf("<LiveStrip />") < header.indexOf("<PageHeader"));
    assert.ok(header.indexOf("<PageHeader") < header.indexOf("<BranchSegment />"));
  });

  it("opens the Assistant from the brief and sends nothing without approval", () => {
    assert.match(
      parts,
      /assistant\?\.open\(\{ prompt: t\(`console\.home\.brief\.prompt\.\$\{a\}`\), send: true \}\)/,
    );
    assert.match(parts, /console\.home\.brief\.approve/);
    assert.match(parts, /availability\.data\?\.available === true/);
  });

  it("shows the Today slot as 'Ready for your yes' cards that open the run to approve", () => {
    assert.match(today, /t\("console\.home\.ready\.title"\)/);
    assert.match(today, /t\("console\.home\.ready\.review"\)/);
    assert.match(today, /data-testid="home-today-brief"/);
  });
});
