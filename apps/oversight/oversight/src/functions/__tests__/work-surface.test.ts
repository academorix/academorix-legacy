import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ARRIVE_ITEM_MS,
  ARRIVE_TOTAL_MS,
  MAX_PULSING,
  MIN_SURFACE,
  PANELS,
  arrivalDelay,
  choose,
  clampWidth,
  clearsSelection,
  clusterSelection,
  createHoverStore,
  defaultMemory,
  entityRefOf,
  fitMemory,
  formatSelection,
  layoutMode,
  markKeyOfPin,
  metresPerPixel,
  markState,
  parseMemory,
  parseSelection,
  pinSelection,
  pulsingIds,
  railOpenFor,
  redirectsToAside,
  resizePanel,
  scaleBar,
  serialiseMemory,
  setPanelOpen,
  shapeSelection,
  surfaceKey,
  surfaceWidth,
  togglePanel,
  widestFor,
} from "../work-surface.function.ts";

/* Panels: sizes and the 640 px rule */

test("the panels' limits are the standard's: 320 (280 to 420) and 360 (320 to 480)", () => {
  assert.deepEqual(PANELS.start, { default: 320, min: 280, max: 420 });
  assert.deepEqual(PANELS.end, { default: 360, min: 320, max: 480 });
  assert.equal(MIN_SURFACE, 640);
  assert.equal(clampWidth("start", 100), 280);
  assert.equal(clampWidth("start", 900), 420);
  assert.equal(clampWidth("end", 100), 320);
  assert.equal(clampWidth("end", 900), 480);
  assert.equal(clampWidth("end", Number.NaN), 360);
});

test("both panels dock where the surface keeps 640 px; narrower, one gives way", () => {
  const m = defaultMemory();
  // 1440 wide with a 48 px rail: 1392 - 680 = 712.
  assert.equal(surfaceWidth(1392, m), 712);
  assert.equal(fitMemory(1392, m).start.open && fitMemory(1392, m).end.open, true);
  // 1024 wide: 976 - 680 = 296, so the one that was not asked for closes.
  const fitted = fitMemory(976, m, "start");
  assert.equal(fitted.start.open, true);
  assert.equal(fitted.end.open, false);
  assert.ok(surfaceWidth(976, fitted) >= MIN_SURFACE);
  assert.equal(fitMemory(976, m, "end").start.open, false);
});

test("opening one panel closes the other when both do not fit", () => {
  let m = fitMemory(976, defaultMemory(), "start");
  m = setPanelOpen(976, m, "end", true);
  assert.equal(m.end.open, true);
  assert.equal(m.start.open, false);
  m = togglePanel(976, m, "start");
  assert.equal(m.start.open, true);
  assert.equal(m.end.open, false);
  // Closing never opens anything.
  m = togglePanel(976, m, "start");
  assert.equal(m.start.open, false);
  assert.equal(m.end.open, false);
});

test("at 1440 both panels stay open together", () => {
  const m = setPanelOpen(
    1392,
    { ...defaultMemory(), end: { open: false, width: 360 } },
    "end",
    true,
  );
  assert.equal(m.start.open && m.end.open, true);
  assert.ok(surfaceWidth(1392, m) >= MIN_SURFACE);
});

test("the surface is never narrower than 640 px: a panel narrows or closes to keep it", () => {
  const wide = resizePanel(1392, defaultMemory(), "start", 420);
  // 1392 - 640 - 360 (the aside) leaves 392 for the start panel, not its 420.
  assert.equal(wide.start.width, 392);
  assert.equal(surfaceWidth(1392, wide), MIN_SURFACE);
  // 1100 wide, aside 360 open: the start panel may be 100 wide at most, so it cannot open.
  const tight = fitMemory(
    1100,
    { start: { open: true, width: 420 }, end: { open: true, width: 480 } },
    "end",
  );
  assert.ok(surfaceWidth(1100, tight) >= MIN_SURFACE);
  assert.equal(tight.end.open, true);
  assert.equal(tight.start.open, false);
  // A drag is clamped to the room: 1000 - 640 = 360 for the aside alone.
  const drag = resizePanel(
    1000,
    { start: { open: false, width: 320 }, end: { open: true, width: 360 } },
    "end",
    480,
  );
  assert.equal(drag.end.width, 360);
  assert.equal(widestFor("start", 1000, drag), 0);
});

test("under 920 px the panels do not dock: the surface is the whole screen (W10)", () => {
  assert.equal(layoutMode(390), "sheet");
  assert.equal(layoutMode(768), "sheet");
  assert.equal(layoutMode(919), "sheet");
  assert.equal(layoutMode(920), "docked");
  assert.equal(layoutMode(1392), "docked");
});

/* What is remembered */

test("what is remembered round-trips, per person and kind of page", () => {
  const m = { start: { open: false, width: 300 }, end: { open: true, width: 400 } };
  assert.deepEqual(parseMemory(serialiseMemory(m)), m);
  assert.notEqual(surfaceKey("off_1", "map"), surfaceKey("off_2", "map"));
  assert.notEqual(surfaceKey("off_1", "map"), surfaceKey("off_1", "venue"));
});

test("only ids and numbers are kept, and a damaged value falls back to the defaults", () => {
  // Nothing but the two panels' open state and width is written.
  const written = JSON.parse(serialiseMemory(defaultMemory())) as Record<string, object>;
  assert.deepEqual(Object.keys(written), ["start", "end"]);
  assert.deepEqual(Object.keys(written.start!), ["open", "width"]);
  assert.deepEqual(parseMemory(null), defaultMemory());
  assert.deepEqual(parseMemory("not json"), defaultMemory());
  assert.deepEqual(parseMemory("[1]"), defaultMemory());
  // A width outside the limits is clamped, a wrong type is ignored.
  const m = parseMemory('{"start":{"open":false,"width":9999},"end":{"open":"yes","width":"x"}}');
  assert.equal(m.start.open, false);
  assert.equal(m.start.width, 420);
  assert.equal(m.end.open, true);
  assert.equal(m.end.width, 360);
});

test("the rail folds on a work surface unless pinned, and the person's own state comes back", () => {
  assert.equal(railOpenFor(true, true, false), false);
  assert.equal(railOpenFor(true, false, true), true);
  assert.equal(railOpenFor(false, true, false), true);
  assert.equal(railOpenFor(false, false, true), false);
});

/* Selection to aside */

test("a pin selects what it is: a branch its academy, a visit, an office, an area, a gap", () => {
  assert.deepEqual(pinSelection("academy:aca_elite:br_1"), { kind: "academy", id: "aca_elite" });
  assert.deepEqual(pinSelection("inspection:ins_9"), { kind: "inspection", id: "ins_9" });
  assert.deepEqual(pinSelection("office:off_a"), { kind: "office", id: "off_a" });
  assert.deepEqual(pinSelection("area:are_x"), { kind: "area", id: "are_x" });
  assert.deepEqual(pinSelection("gap:gap_3"), { kind: "gap", id: "gap_3" });
  assert.deepEqual(pinSelection("venue:ven_2"), { kind: "venue", id: "ven_2" });
  assert.equal(pinSelection("something"), null);
});

test("a ring selects its office or its area; a shape its zone, its reach or its cell", () => {
  assert.deepEqual(clusterSelection("wide", "off_a"), { kind: "office", id: "off_a" });
  assert.deepEqual(clusterSelection("cluster", "are_x"), { kind: "area", id: "are_x" });
  assert.deepEqual(shapeSelection("zone:z1"), { kind: "zone", id: "z1" });
  assert.deepEqual(shapeSelection("reach:ven_2"), { kind: "reach", id: "ven_2" });
  assert.deepEqual(shapeSelection("cell_17"), { kind: "cell", id: "cell_17" });
});

test("a selection is written in the address and read back; a bad value is none", () => {
  const s = { kind: "academy", id: "aca_elite" } as const;
  assert.equal(formatSelection(s), "academy:aca_elite");
  assert.deepEqual(parseSelection("academy:aca_elite"), s);
  assert.deepEqual(parseSelection("cell:a:b"), { kind: "cell", id: "a:b" });
  assert.equal(parseSelection("nothing:x"), null);
  assert.equal(parseSelection("academy:"), null);
  assert.equal(parseSelection(null), null);
});

test("the records of the map open in the aside; a case or an alert keeps its drawer", () => {
  for (const kind of ["academy", "area", "office", "inspection"] as const)
    assert.equal(redirectsToAside({ kind, id: "x" }), true);
  for (const kind of ["alert", "case", "request", "requirement"] as const)
    assert.equal(redirectsToAside({ kind, id: "x" }), false);
  assert.deepEqual(entityRefOf({ kind: "area", id: "are_x" }), { kind: "area", id: "are_x" });
  assert.equal(entityRefOf({ kind: "cell", id: "c" }), null);
});

test("Escape clears a selection, and only when there is one", () => {
  const s = { kind: "area", id: "are_x" } as const;
  assert.equal(clearsSelection("Escape", s), true);
  assert.equal(clearsSelection("Escape", null), false);
  assert.equal(clearsSelection("Enter", s), false);
});

/* Pin states */

test("pins arrive staggered over 600 ms in all, the last starting when the first still runs", () => {
  assert.equal(arrivalDelay(0, 50), 0);
  assert.equal(arrivalDelay(49, 50), ARRIVE_TOTAL_MS - ARRIVE_ITEM_MS);
  assert.equal(arrivalDelay(49, 50) + ARRIVE_ITEM_MS, ARRIVE_TOTAL_MS);
  assert.equal(arrivalDelay(0, 1), 0);
  assert.ok(arrivalDelay(10, 50) < arrivalDelay(11, 50));
  assert.equal(arrivalDelay(99, 50), ARRIVE_TOTAL_MS - ARRIVE_ITEM_MS);
});

test("at most twelve marks pulse in view, the most urgent first", () => {
  const marks = Array.from({ length: 30 }, (_, i) => ({
    id: `p${String(i).padStart(2, "0")}`,
    at: [55 + i / 100, 25] as const,
    attention: i % 2 === 0,
    rank: 30 - i,
  }));
  const all = pulsingIds(marks, null);
  assert.equal(all.size, MAX_PULSING);
  // Even i need attention; the lowest ranks (highest i) are the most urgent.
  assert.ok(all.has("p28"));
  assert.ok(!all.has("p00"));
  assert.ok(!all.has("p01"));
});

test("only marks in view pulse, and none without a need", () => {
  const marks = [
    { id: "in", at: [55.3, 25.2] as const, attention: true, rank: 1 },
    { id: "out", at: [57, 24] as const, attention: true, rank: 0 },
    { id: "fine", at: [55.3, 25.3] as const, attention: false, rank: 0 },
  ];
  const ids = pulsingIds(marks, [55, 25, 56, 26]);
  assert.deepEqual([...ids], ["in"]);
  assert.equal(pulsingIds([], null).size, 0);
  assert.equal(pulsingIds(marks, null, 0).size, 0);
});

test("a mark is selected, lit, dimmed while another is selected, or at rest", () => {
  assert.equal(markState("a", null, null), "rest");
  assert.equal(markState("a", "a", null), "hover");
  assert.equal(markState("a", null, "a"), "selected");
  assert.equal(markState("a", "a", "a"), "selected");
  assert.equal(markState("a", null, "b"), "dimmed");
  assert.equal(markState("a", "a", "b"), "hover");
});

/* The list twin */

test("a list row and the pins of the same academy share one key", () => {
  const row = formatSelection({ kind: "academy", id: "aca_elite" });
  assert.equal(markKeyOfPin("academy:aca_elite:br_1"), row);
  assert.equal(markKeyOfPin("academy:aca_elite:br_2"), row);
  assert.equal(markKeyOfPin("unknown-mark"), "unknown-mark");
});

test("hovering a row lights its mark and the other way round, through one store", () => {
  const store = createHoverStore();
  const seen: (string | null)[] = [];
  const stop = store.subscribe(() => seen.push(store.get()));
  store.set("academy:aca_elite"); // a row
  store.set("academy:aca_elite"); // the same key again: no change to announce
  store.set("area:are_x"); // a pin
  store.set(null);
  assert.deepEqual(seen, ["academy:aca_elite", "area:are_x", null]);
  stop();
  store.set("office:off_a");
  assert.equal(seen.length, 3);
  assert.equal(store.get(), "office:off_a");
});

test("choosing a row selects it and flies to its place, if it has one", () => {
  const s = { kind: "academy", id: "aca_elite" } as const;
  assert.deepEqual(choose(s, [55.3, 25.2]), { selection: s, flyTo: [55.3, 25.2] });
  assert.equal(choose(s, null).flyTo, null);
});

/* The scale bar */

test("the scale bar is a round distance that fits the width", () => {
  const near = scaleBar(metresPerPixel(25.2, 12));
  assert.ok([1, 2, 5].includes(near.metres / 10 ** Math.floor(Math.log10(near.metres))));
  assert.ok(near.px > 0 && near.px <= 100);
  const far = scaleBar(metresPerPixel(25.2, 6));
  assert.ok(far.metres > near.metres);
  // One zoom in halves the metres per pixel.
  assert.ok(Math.abs(metresPerPixel(25, 7) * 2 - metresPerPixel(25, 6)) < 1e-6);
  assert.deepEqual(scaleBar(0), { metres: 0, px: 0 });
});
