import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextSetupVisit, setupVisitKey, type SetupVisit } from "./setup-visit-model";

const HOME = setupVisitKey("ten_1", "/");
const PEOPLE = setupVisitKey("ten_1", "/people");

describe("set-up mode, one decision per page visit (no layout shift)", () => {
  it("a visit is the academy and the path", () => {
    assert.equal(setupVisitKey("ten_1", "/"), HOME);
    assert.notEqual(setupVisitKey("ten_2", "/"), HOME);
    assert.notEqual(PEOPLE, HOME);
  });

  it("the first visit waits (the console is not booted) until the read answers", () => {
    const first = nextSetupVisit(null, {
      visit: HOME,
      settled: false,
      active: false,
      waitedFor: null,
    });
    assert.deepEqual(first, { visit: HOME, n: 0, decided: null, booted: false });
    const answered = nextSetupVisit(first, {
      visit: HOME,
      settled: true,
      active: true,
      waitedFor: null,
    });
    assert.deepEqual(answered, { visit: HOME, n: 0, decided: true, booted: true });
  });

  it("past the wait the visit is decided out of set-up mode, and a late answer never flips it", () => {
    const first = nextSetupVisit(null, {
      visit: HOME,
      settled: false,
      active: false,
      waitedFor: null,
    });
    const timedOut = nextSetupVisit(first, {
      visit: HOME,
      settled: false,
      active: false,
      waitedFor: 0,
    });
    assert.equal(timedOut.decided, false);
    assert.equal(timedOut.booted, true);
    const late = nextSetupVisit(timedOut, {
      visit: HOME,
      settled: true,
      active: true,
      waitedFor: 0,
    });
    assert.equal(late, timedOut);
  });

  it("a decided visit is kept: going live shows on the next page, not on this one", () => {
    const on = nextSetupVisit(null, { visit: HOME, settled: true, active: true, waitedFor: null });
    const live = nextSetupVisit(on, { visit: HOME, settled: true, active: false, waitedFor: null });
    assert.equal(live, on);
    const next = nextSetupVisit(live, {
      visit: PEOPLE,
      settled: true,
      active: false,
      waitedFor: null,
    });
    assert.deepEqual(next, { visit: PEOPLE, n: 1, decided: false, booted: true });
  });

  it("a new page whose read is out waits on its own; an earlier visit's wait never closes it", () => {
    const first: SetupVisit = { visit: HOME, n: 0, decided: true, booted: true };
    // The academy switched: its read is out, and the wait that ran out was visit 0's.
    const other = setupVisitKey("ten_2", "/");
    const fresh = nextSetupVisit(first, {
      visit: other,
      settled: false,
      active: false,
      waitedFor: 0,
    });
    assert.deepEqual(fresh, { visit: other, n: 1, decided: null, booted: true });
    const closed = nextSetupVisit(fresh, {
      visit: other,
      settled: false,
      active: false,
      waitedFor: 1,
    });
    assert.equal(closed.decided, false);
  });
});
