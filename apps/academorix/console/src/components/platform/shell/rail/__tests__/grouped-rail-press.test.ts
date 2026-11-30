import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import * as model from "../rail-open-model";

/*
 * A press on a section row of the Grouped rail, replayed as react-aria (3.53, useGridListItem) runs
 * it: the row's own onAction, if it has one, and then the tree's toggleKey, which toggles the set the
 * tree was drawn with and reports it through onExpandedChange. The owner's report (27 Nov, staging):
 * with Schedule open no other section opened. ACA-2128 had fixed the same press in the old nav tree.
 */

const SCHEDULE = "section:schedule";
const ATTENDANCE = "section:attendance";
const PEOPLE = "section:people";

const source = readFileSync(new URL("../grouped-rail.tsx", import.meta.url), "utf8");

/** The props of the section row that holds pages (the one drawn with a Submenu), up to its icon. */
function expandableRow(src: string): string {
  const submenu = src.indexOf("<Sidebar.Submenu>");
  assert.ok(submenu > 0, "the rail draws a section's pages in a Submenu");
  const start = src.lastIndexOf("<Sidebar.MenuItem", submenu);
  return src.slice(start, src.indexOf("{icon}", start));
}

/** The tree's own toggle: the drawn set with the pressed key flipped. */
function treeToggle(drawn: ReadonlySet<string>, pressed: string): Set<string> {
  const next = new Set(drawn);
  if (!next.delete(pressed)) next.add(pressed);
  return next;
}

/** One press on a section row: the tree toggles and the rail answers through onExpandedChange. */
function press(drawn: ReadonlySet<string>, pressed: string): Set<string> {
  return model.accordionOpen(drawn, treeToggle(drawn, pressed));
}

describe("Grouped rail: a section opens while another is open", () => {
  it("an expandable section row has no onAction of its own (ACA-2128)", () => {
    assert.ok(
      !/\bonAction=/.test(expandableRow(source)),
      "a row with pages is toggled by the tree; an own onAction makes a second toggle",
    );
  });

  it("onExpandedChange compares with the drawn set, not a queued update", () => {
    assert.match(
      source,
      /onExpandedChange=\{\(keys\) =>\s*setExpanded\(remember\(accordionOpen\(expanded, /,
    );
  });

  it("with Schedule open, pressing Attendance opens Attendance", () => {
    assert.equal(typeof model.accordionOpen, "function");
    assert.deepEqual([...press(new Set([SCHEDULE]), ATTENDANCE)], [ATTENDANCE]);
  });

  it("with Schedule open, pressing People opens People, and the next press Attendance", () => {
    const people = press(new Set([SCHEDULE]), PEOPLE);
    assert.deepEqual([...people], [PEOPLE]);
    assert.deepEqual([...press(people, ATTENDANCE)], [ATTENDANCE]);
  });

  it("pressing the open section closes it; nothing open, any section opens", () => {
    assert.equal(press(new Set([SCHEDULE]), SCHEDULE).size, 0);
    assert.deepEqual([...press(new Set(), ATTENDANCE)], [ATTENDANCE]);
  });

  it("a press that reaches the rail twice gives the same answer both times", () => {
    const drawn = new Set([SCHEDULE]);
    const reported = treeToggle(drawn, ATTENDANCE);
    const first = model.accordionOpen(drawn, reported);
    const second = model.accordionOpen(drawn, reported);
    assert.deepEqual([...first], [ATTENDANCE]);
    assert.deepEqual([...second], [ATTENDANCE]);
  });

  it("a remembered set of several open sections keeps the one just opened", () => {
    assert.deepEqual([...press(new Set([SCHEDULE, PEOPLE]), ATTENDANCE)], [ATTENDANCE]);
  });
});
