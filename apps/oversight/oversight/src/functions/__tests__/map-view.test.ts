import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_LAYERS,
  inBounds,
  metricOf,
  modeOf,
  parseMapView,
  registerLink,
  withMapView,
} from "../map-view.function.ts";

const parse = (query: string) => parseMapView(new URLSearchParams(query));

test("a bare address is the pins view with the default places", () => {
  const view = parse("");
  assert.deepEqual(view.layers, DEFAULT_LAYERS);
  assert.equal(view.figures, null);
  assert.equal(modeOf(view.figures), "pins");
  assert.equal(withMapView(new URLSearchParams(), view).toString(), "");
});

test("old links that named a page land on its layer", () => {
  assert.equal(parse("view=heat").figures, "participation");
  assert.equal(parse("view=coverage").figures, "coverage");
  assert.equal(parse("view=academies").figures, null);
  // A figures layer in the address wins over the old name, an empty one too.
  assert.equal(parse("view=heat&figures=incidents").figures, "incidents");
  assert.equal(parse("view=heat&figures=").figures, null);
});

test("the view round-trips through the address and keeps what is not its own", () => {
  const query =
    "drawer=academy%3Aaca_x&layers=academies%2Cinspections&figures=participation&pins=licence&as=areas&month=2026-10-01&scope=off_a&sport=football&band=below&status=expiring";
  const view = parse(query);
  assert.deepEqual(view.layers, ["academies", "inspections"]);
  assert.equal(view.pinsBy, "licence");
  assert.equal(view.showAs, "areas");
  const out = withMapView(new URLSearchParams("drawer=academy%3Aaca_x&view=heat"), view);
  assert.equal(out.get("view"), null);
  assert.equal(out.get("drawer"), "academy:aca_x");
  assert.deepEqual(parseMapView(out), view);
});

test("unknown values fall back, never through to a query", () => {
  const view = parse("layers=homes,branches&figures=people&sport=chess&minutes=5&month=soon");
  assert.deepEqual(view.layers, ["branches"]);
  assert.equal(view.figures, null);
  assert.equal(view.sport, null);
  assert.equal(view.minutes, 20);
  assert.equal(view.month, null);
});

test("one figures layer maps to one mode and at most one heat metric", () => {
  assert.equal(modeOf("overdue"), "pins");
  assert.equal(modeOf("incidents"), "heat");
  assert.equal(modeOf("coverage"), "coverage");
  assert.equal(metricOf("coverage"), null);
  assert.equal(metricOf("children"), "children");
});

test("the register link carries the same filters", () => {
  assert.equal(registerLink(parse("")), "/academies");
  assert.equal(
    registerLink(parse("scope=off_a&band=below&figures=participation")),
    "/academies?scope=off_a&band=below",
  );
});

test("a point is in view when the bounds hold it, or when there are none yet", () => {
  assert.equal(inBounds([10, 10], null), true);
  assert.equal(inBounds([10, 10], [0, 0, 20, 20]), true);
  assert.equal(inBounds([30, 10], [0, 0, 20, 20]), false);
});
