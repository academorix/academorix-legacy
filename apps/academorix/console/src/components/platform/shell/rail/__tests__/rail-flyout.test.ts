import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import * as model from "../rail-flyout-model";

/*
 * The folded rail's flyout, replayed step by step (the owner's 27 Nov report: "nothing on the page is
 * clickable"). Before, the pressed section outlived an unfold, so folding again (the fold button, or a
 * resize through the 768 px breakpoint) re-opened the flyout by itself, anchored to a row that was gone,
 * as a modal popover whose underlay and inert outside took the whole page. Now an unfold, a new route or
 * the section leaving the rail closes it, the rail mounts it only while it shows, and it is not modal.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const RAILS = {
  Grouped: read("../grouped-rail.tsx"),
  "Two-level": read("../two-level-rail.tsx"),
};
const FLYOUT = read("../section-flyout.tsx");

const ROUTE = "section:schedule|sessions";
const SCHEDULE = "schedule";
const PEOPLE = "people";
const drawn = new Set([SCHEDULE, PEOPLE]);
const has = (id: string) => drawn.has(id);

/** One render of the rail: what it keeps after drawing, and the flyout it mounts. */
function draw(state: model.FlyoutState, folded: boolean, route = ROUTE) {
  const next = model.syncFlyout(state, { folded, route, has });
  return { state: next, shown: model.shownFlyout(next, folded) };
}

describe("folded rail flyout: never outlives the fold", () => {
  it("fold, open, unfold, refold: closed at the unfold and still closed after the refold", () => {
    let step = draw(model.flyoutStart(true, ROUTE), true);
    step = draw(model.pressFlyout(step.state, SCHEDULE), true);
    assert.equal(step.shown, SCHEDULE, "a press on the folded rail opens the section's flyout");

    step = draw(step.state, false);
    assert.equal(step.state.open, null, "unfolding closes the flyout");
    assert.equal(step.shown, null, "an open rail mounts no flyout");

    step = draw(step.state, true);
    assert.equal(step.state.open, null, "folding again does not re-open it");
    assert.equal(step.shown, null);
  });

  it("a resize through the breakpoint (folded, then phone, then folded) closes it the same way", () => {
    let step = draw(model.pressFlyout(model.flyoutStart(true, ROUTE), PEOPLE), true);
    assert.equal(step.shown, PEOPLE);
    for (const folded of [false, false, true, true]) {
      step = draw(step.state, folded);
      assert.equal(step.shown, null);
    }
  });

  it("the flyout never shows while the rail is open, whatever was pressed", () => {
    const open = model.pressFlyout(model.flyoutStart(true, ROUTE), SCHEDULE);
    assert.equal(model.shownFlyout(open, false), null);
    const unfolded = model.flyoutStart(false, ROUTE);
    assert.equal(model.pressFlyout(unfolded, SCHEDULE).open, null, "an open rail has no flyout");
    assert.equal(draw(model.pressFlyout(unfolded, SCHEDULE), false).shown, null);
  });

  it("a new route or the section leaving the rail closes it", () => {
    const open = model.pressFlyout(model.flyoutStart(true, ROUTE), SCHEDULE);
    assert.equal(draw(open, true, "section:people|people").shown, null);
    const gone = model.syncFlyout(open, { folded: true, route: ROUTE, has: () => false });
    assert.equal(gone.open, null);
  });

  it("a second press on the open section closes it; another section takes over", () => {
    const start = model.flyoutStart(true, ROUTE);
    const schedule = model.pressFlyout(start, SCHEDULE);
    assert.equal(model.pressFlyout(schedule, SCHEDULE).open, null);
    assert.equal(model.pressFlyout(schedule, PEOPLE).open, PEOPLE);
    assert.equal(model.closeFlyout(schedule).open, null);
  });

  it("drawing again with nothing changed keeps the same state (no render loop)", () => {
    const open = model.pressFlyout(model.flyoutStart(true, ROUTE), SCHEDULE);
    assert.equal(model.syncFlyout(open, { folded: true, route: ROUTE, has }), open);
  });
});

for (const [name, source] of Object.entries(RAILS)) {
  describe(`${name} rail: the flyout follows the fold`, () => {
    it("keeps the flyout in the model, synced with the fold and the route on every draw", () => {
      assert.match(source, /useState\(\(\) => flyoutStart\(folded, routeKey\)\)/);
      assert.match(
        source,
        /const fly = syncFlyout\(drawnFlyout, \{\s*folded,\s*route: routeKey,\s*has: /,
      );
      assert.match(source, /if \(fly !== drawnFlyout\) setFlyout\(fly\);/);
      assert.match(source, /const flyout = shownFlyout\(fly, folded\);/);
      assert.match(source, /setFlyout\(\(f\) => pressFlyout\(f, s\.id\)\)/);
      assert.ok(
        !/useState<string \| null>\(null\);\s*const (flyout|flyoutSection)/.test(source),
        "no bare pressed-section state that outlives an unfold",
      );
    });

    it("mounts the flyout only while a section shows on the folded rail", () => {
      assert.match(source, /\{flyoutSection \? \(\s*<SectionFlyout/);
      assert.ok(!/\{folded \? \(\s*<SectionFlyout/.test(source), "never mounted just for the fold");
    });

    it("never hides or locks the page itself", () => {
      assert.ok(!/\binert\b/.test(source));
      assert.ok(!/<(main|div)[^>]*aria-hidden/.test(source));
    });
  });
}

describe("the flyout is not modal (ui.md 5e, Overlays)", () => {
  it("is a non-modal popover: no underlay, nothing outside hidden or inert", () => {
    assert.match(FLYOUT, /<Popover\.Content\s[^>]*\bisNonModal\b/);
    assert.ok(!/\bModal\b|\binert\b|ariaHideOutside/.test(FLYOUT));
  });

  it("is open whenever it is mounted, and every way out reaches the rail", () => {
    assert.match(
      FLYOUT,
      /<Popover isOpen onOpenChange=\{\(o\) => \(o \? undefined : onClose\(\)\)\}>/,
    );
    assert.match(FLYOUT, /section: RailSection;/);
  });

  it("closes on a press outside it, but leaves a press on its own row to the rail's toggle", () => {
    assert.match(FLYOUT, /document\.addEventListener\("pointerdown", onPointerDown, true\)/);
    assert.match(FLYOUT, /document\.removeEventListener\("pointerdown", onPointerDown, true\)/);
    assert.match(
      FLYOUT,
      /if \(panel\.current\?\.contains\(e\.target\) \|\| inTrigger\(anchor\.current, e\.target\)\) return;\s*onClose\(\);/,
    );
    assert.match(
      FLYOUT,
      /shouldCloseOnInteractOutside=\{\(el\) => !inTrigger\(anchor\.current, el\)\}/,
    );
  });
});
