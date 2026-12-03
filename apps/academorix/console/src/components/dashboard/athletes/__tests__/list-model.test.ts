/*
 * The athletes list against its boards (ACA-2646, ListAnatomy / ListRows / ListToolbar): the grid's
 * columns and their order, the attendance bar's tone, the view chips' counts, and the list head in
 * three bands (head, view strip, one toolbar line) with no figure row and no sideways scroll.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  GRID_COLUMN_IDS,
  attendanceTone,
  characterChosen,
  gridColumns,
  viewCount,
} from "../list-model.ts";

const view = readFileSync(new URL("../../athletes-view.tsx", import.meta.url), "utf8");

describe("athletes grid columns", () => {
  it("are the boards': athlete, team, character, attendance, fees, status", () => {
    assert.deepEqual(
      [...GRID_COLUMN_IDS],
      ["name", "team", "character", "attendance", "balance", "status"],
    );
  });

  it("keep the board's order and skip what is not a grid column", () => {
    const all = [
      "guardian",
      "status",
      "displayId",
      "balance",
      "name",
      "sport",
      "attendance",
      "character",
      "team",
    ];
    const shown = gridColumns(all.map((id) => ({ id })));
    assert.deepEqual(
      shown.map((c) => c.id),
      ["name", "team", "character", "attendance", "balance", "status"],
    );
  });

  it("leave a missing column out instead of failing", () => {
    assert.deepEqual(
      gridColumns([{ id: "status" }, { id: "name" }]).map((c) => c.id),
      ["name", "status"],
    );
  });
});

describe("athlete character (ACA-3346)", () => {
  it("is chosen only when the server's avatar names a character", () => {
    assert.equal(characterChosen({ character: "zayd" }), true);
    assert.equal(characterChosen(null), false);
    assert.equal(characterChosen(undefined), false);
    assert.equal(characterChosen({ style: "kit", extras: [] }), false);
    assert.equal(characterChosen({ character: "" }), false);
    assert.equal(characterChosen({ character: 7 }), false);
  });

  it("never puts a photo in a list row: the row's face is the character", () => {
    const photo = view.slice(
      view.indexOf("function Photo("),
      view.indexOf("function Photo(") + 900,
    );
    assert.doesNotMatch(photo, /photoUrl/);
    assert.match(photo, /pickedFace\(row\.athlete\.avatar/);
  });
});

describe("attendance tone", () => {
  it("is the mark from 85, a warning from 70, danger below", () => {
    assert.equal(attendanceTone(100), "mark");
    assert.equal(attendanceTone(85), "mark");
    assert.equal(attendanceTone(84), "warning");
    assert.equal(attendanceTone(70), "warning");
    assert.equal(attendanceTone(69), "danger");
    assert.equal(attendanceTone(0), "danger");
  });
});

describe("view chip counts", () => {
  it("show the server's total, nothing while loading, no number when the read failed", () => {
    assert.equal(viewCount({ data: { total: 412 }, isError: false }), 412);
    assert.equal(viewCount({ data: { total: 0 }, isError: false }), 0);
    assert.equal(viewCount({ isError: false }), undefined);
    assert.equal(viewCount({ data: { total: 9 }, isError: true }), null);
  });
});

describe("the list head in three bands (ListToolbar)", () => {
  it("has no row of figure tiles above the list", () => {
    assert.doesNotMatch(view, /AthleteStrip|<KpiStrip|<MetricKpi/);
  });

  it("puts each built-in view's count on its chip", () => {
    assert.match(view, /count: v\.builtIn \? counts\[v\.id\] : undefined/);
    assert.match(view, /const counts = useBuiltInViewCounts\(\);/);
  });

  it("draws search, filters, layout and group on one toolbar line", () => {
    const line = view.slice(view.indexOf('data-testid="athletes-toolbar"'));
    const end = line.indexOf("</Card>");
    const toolbar = line.slice(0, end);
    for (const part of ["<SearchFilter", "<FilterBar", "<LayoutControl", "<GroupMenu"])
      assert.ok(toolbar.includes(part), `${part} sits on the toolbar line`);
    assert.ok(
      toolbar.indexOf("<SearchFilter") < toolbar.indexOf("<FilterBar") &&
        toolbar.indexOf("<FilterBar") < toolbar.indexOf("<LayoutControl"),
      "search, then filters, then the arrange controls",
    );
  });

  it("has one primary in the head and the rest under More", () => {
    assert.match(
      view,
      /<ActionMenu\s+showLabel\s+label=\{t\("console\.athletes\.list\.moreActions"\)\}/,
    );
    assert.match(view, /id: "export",[\s\S]{0,400}spots: \["page"\]/);
  });

  it("writes the count in the line under the title, never as a chip beside it", () => {
    assert.doesNotMatch(view, /count=\{page\.data\?\.total\}/);
    assert.match(view, /console\.athletes\.list\.countLine/);
  });

  it("fits the grid without a forced 1040 px width", () => {
    assert.doesNotMatch(view, /min-w-\[1040px\]/);
    assert.match(view, /gridColumns\(COLUMNS\)/);
  });
});
