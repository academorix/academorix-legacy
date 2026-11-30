/*
 * Behaviour pin for `useCountdown` (src/components/land/kit/form-states.tsx), the "too many tries"
 * wait: it counts a limit down once a second, restarts when the limit or the key changes, and
 * reads 0 for "no wait". The restart is derived while rendering (oxlint
 * react/set-state-in-effect), so the number on the first render of a new wait is the new number,
 * never the old one. The hook text is cut out of its source and run on the small hook runtime in
 * scripts/functions/hook-harness.function.mjs with a fake clock.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

let now;
let timers;
beforeEach(() => {
  now = 1_000_000;
  timers = [];
  globalThis.Date = class extends Date {
    static now() {
      return now;
    }
  };
  globalThis.window = {
    setInterval: (fn, ms) => timers.push({ fn, ms, live: true }),
    clearInterval: (id) => {
      timers[id - 1].live = false;
    },
  };
});

/** Advance the fake clock one second and fire every live interval. */
const tick = () => {
  now += 1000;
  for (const t of timers.filter((x) => x.live)) t.fn();
};

const useCountdown = loadFunction("src/components/land/kit/form-states.tsx", "useCountdown", {
  useState: react.useState,
  useEffect: react.useEffect,
});

describe("useCountdown", () => {
  it("is 0 for no wait and starts no timer", () => {
    const root = mount(() => useCountdown(null));
    assert.equal(root.value, 0);
    assert.equal(timers.length, 0);
  });

  it("counts a limit down once a second and stops at 0", () => {
    const root = mount(() => useCountdown(3));
    assert.equal(root.value, 3);
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 1000);
    tick();
    root.flush();
    assert.equal(root.value, 2);
    tick();
    tick();
    root.flush();
    assert.equal(root.value, 0);
    assert.equal(timers[0].live, false, "the interval ends at 0");
  });

  it("restarts at once on a new limit, and on the same limit with a new key", () => {
    let seconds = 3;
    let key = "a";
    const seen = [];
    const root = mount(() => {
      const v = useCountdown(seconds, key);
      seen.push(v);
      return v;
    });
    tick();
    root.flush();
    assert.equal(root.value, 2);

    seen.length = 0;
    seconds = 10;
    root.rerender();
    assert.equal(seen[0], 10, "the first render of the new limit shows the new number");
    assert.equal(root.value, 10);
    assert.equal(timers.filter((t) => t.live).length, 1, "the old interval is gone");

    tick();
    root.flush();
    assert.equal(root.value, 9);

    seen.length = 0;
    key = "b";
    root.rerender();
    assert.equal(seen[0], 10, "the same limit under a new key starts over");
    assert.equal(root.value, 10);
  });

  it("reads 0 when the wait ends, and the new number when the same wait comes back", () => {
    let seconds = 5;
    const seen = [];
    const root = mount(() => {
      const v = useCountdown(seconds);
      seen.push(v);
      return v;
    });
    tick();
    tick();
    root.flush();
    assert.equal(root.value, 3);

    seconds = null;
    root.rerender();
    assert.equal(root.value, 0);
    assert.equal(timers.filter((t) => t.live).length, 0);

    seen.length = 0;
    seconds = 5;
    root.rerender();
    assert.equal(seen[0], 5, "never the stale 3 from before the pause");
    assert.equal(root.value, 5);
  });

  it("clears its interval when it unmounts", () => {
    const root = mount(() => useCountdown(5));
    root.unmount();
    assert.equal(timers.filter((t) => t.live).length, 0);
  });
});
