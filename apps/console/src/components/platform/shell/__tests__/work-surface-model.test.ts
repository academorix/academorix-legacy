import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  WORK_SHEET_QUERY,
  crumbsKey,
  currentView,
  declaredCrumbs,
  parsePin,
  pressRail,
  railState,
  viewsKey,
  workPanelMode,
} from "../work-surface-model";

const off = { active: false, personal: true, pinned: false, peek: false };

describe("work surface rail", () => {
  it("is the person's own state off a work surface", () => {
    assert.deepEqual(railState(off), { open: true, overlay: false });
    assert.deepEqual(railState({ ...off, personal: false, pinned: true }), {
      open: false,
      overlay: false,
    });
  });

  it("folds on entering, whatever the person's state", () => {
    assert.deepEqual(railState({ ...off, active: true }), { open: false, overlay: false });
  });

  it("opens over the content on peek, and pushes only when pinned", () => {
    assert.deepEqual(railState({ ...off, active: true, peek: true }), {
      open: true,
      overlay: true,
    });
    assert.deepEqual(railState({ ...off, active: true, pinned: true, peek: true }), {
      open: true,
      overlay: false,
    });
  });

  it("gives the personal state back on leaving", () => {
    const on = railState({ ...off, active: true, personal: false });
    const left = railState({ ...off, active: false, personal: false });
    assert.equal(on.open, false);
    assert.equal(left.open, false);
    assert.equal(railState({ ...off, active: false, personal: true }).open, true);
  });

  it("presses folded, peek, pinned, folded", () => {
    const a = pressRail({ pinned: false, peek: false });
    assert.deepEqual(a, { pinned: false, peek: true });
    const b = pressRail(a);
    assert.deepEqual(b, { pinned: true, peek: false });
    assert.deepEqual(pressRail(b), { pinned: false, peek: false });
  });

  it("reads the remembered pin", () => {
    assert.equal(parsePin("1"), true);
    assert.equal(parsePin("0"), false);
    assert.equal(parsePin(null), false);
  });
});

describe("work surface views", () => {
  const views = [
    { id: "week", label: "Week" },
    { id: "map", label: "Map" },
  ];

  it("keeps the asked view, else the first", () => {
    assert.equal(currentView(views, "map"), "map");
    assert.equal(currentView(views, "nope"), "week");
    assert.equal(currentView(views, undefined), "week");
    assert.equal(currentView([], "map"), null);
  });

  it("keys the same list the same", () => {
    assert.equal(viewsKey(views), viewsKey([...views]));
    assert.notEqual(viewsKey(views), viewsKey(views.slice(1)));
    assert.equal(viewsKey(undefined), "");
  });
});

describe("work surface top bar slots", () => {
  it("keeps the derived breadcrumb when nothing is declared", () => {
    assert.equal(declaredCrumbs(undefined), null);
    assert.equal(declaredCrumbs([]), null);
    assert.equal(declaredCrumbs(["  ", ""]), null);
  });

  it("drops empty parts of a declared breadcrumb", () => {
    assert.deepEqual(declaredCrumbs(["Website", " ", "Home "]), ["Website", "Home"]);
  });

  it("keys the same parts the same", () => {
    assert.equal(crumbsKey(["Website", "Home"]), crumbsKey(["Website", "Home"]));
    assert.notEqual(crumbsKey(["Website", "Home"]), crumbsKey(["Website", "About"]));
    assert.equal(crumbsKey(undefined), "");
  });
});

describe("work surface panel place", () => {
  it("rises as a bottom sheet below 1000 px", () => {
    assert.equal(WORK_SHEET_QUERY, "(max-width: 999px)");
    assert.equal(workPanelMode({ phone: false, sheet: true, dock: false }), "sheet");
  });

  it("is a drawer up to the dock width, then docked", () => {
    assert.equal(workPanelMode({ phone: false, sheet: false, dock: false }), "drawer");
    assert.equal(workPanelMode({ phone: false, sheet: false, dock: true }), "dock");
  });

  it("is not shown on a phone (read-only)", () => {
    assert.equal(workPanelMode({ phone: true, sheet: true, dock: false }), "none");
  });
});
