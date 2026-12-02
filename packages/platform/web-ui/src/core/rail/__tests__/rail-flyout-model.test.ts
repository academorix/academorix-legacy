import { describe, expect, it } from "vitest";

import * as model from "../rail-flyout-model";

/*
 * The folded rail's flyout, replayed step by step (the owner's 27 Nov report: "nothing on the page is
 * clickable"). An unfold, a new route or the section leaving the rail closes it, so folding again never
 * re-opens a flyout by itself. The console keeps the source checks of its own rails (rail-flyout.test.ts).
 */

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
    expect(step.shown).toBe(SCHEDULE);

    step = draw(step.state, false);
    expect(step.state.open).toBeNull();
    expect(step.shown).toBeNull();

    step = draw(step.state, true);
    expect(step.state.open).toBeNull();
    expect(step.shown).toBeNull();
  });

  it("a resize through the breakpoint (folded, then phone, then folded) closes it the same way", () => {
    let step = draw(model.pressFlyout(model.flyoutStart(true, ROUTE), PEOPLE), true);
    expect(step.shown).toBe(PEOPLE);
    for (const folded of [false, false, true, true]) {
      step = draw(step.state, folded);
      expect(step.shown).toBeNull();
    }
  });

  it("the flyout never shows while the rail is open, whatever was pressed", () => {
    const open = model.pressFlyout(model.flyoutStart(true, ROUTE), SCHEDULE);
    expect(model.shownFlyout(open, false)).toBeNull();
    const unfolded = model.flyoutStart(false, ROUTE);
    expect(model.pressFlyout(unfolded, SCHEDULE).open).toBeNull();
    expect(draw(model.pressFlyout(unfolded, SCHEDULE), false).shown).toBeNull();
  });

  it("a new route or the section leaving the rail closes it", () => {
    const open = model.pressFlyout(model.flyoutStart(true, ROUTE), SCHEDULE);
    expect(draw(open, true, "section:people|people").shown).toBeNull();
    const gone = model.syncFlyout(open, { folded: true, route: ROUTE, has: () => false });
    expect(gone.open).toBeNull();
  });

  it("a second press on the open section closes it; another section takes over", () => {
    const schedule = model.pressFlyout(model.flyoutStart(true, ROUTE), SCHEDULE);
    expect(model.pressFlyout(schedule, SCHEDULE).open).toBeNull();
    expect(model.pressFlyout(schedule, PEOPLE).open).toBe(PEOPLE);
    expect(model.closeFlyout(schedule).open).toBeNull();
  });

  it("drawing again with nothing changed keeps the same state (no render loop)", () => {
    const open = model.pressFlyout(model.flyoutStart(true, ROUTE), SCHEDULE);
    expect(model.syncFlyout(open, { folded: true, route: ROUTE, has })).toBe(open);
  });
});
