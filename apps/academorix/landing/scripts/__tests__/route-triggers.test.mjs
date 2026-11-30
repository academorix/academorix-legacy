/*
 * Behaviour pins for the shell's scroll triggers.
 *
 * - The top stack's headroom (`decideHead`, src/components/land/shell/top-stack-state.ts; ui.md "The
 *   landing's top stack", ACA-2449): one controller for the banner, header and sub-nav. It replaced
 *   the header's own headroom and the pinned-bar rule that kept the header away while a sub-nav was
 *   pinned (the owner's round 2 recording: the header vanished near the top, and a fast scroll up
 *   showed no header at all). The decision is a pure function, cut out of its source and run here.
 * - The lime-action watch (`useOtherVolt`, src/components/land/shell/volt.ts), which listed the route as
 *   an effect dependency only to start again on a route change (oxlint
 *   react/exhaustive-effect-dependencies); it now keeps one effect and restarts through
 *   `useAfterChange` (src/components/land/util/use-after-change.ts). The old hook is copied here word
 *   for word; each case runs old and new on the same fake page and compares what the page can see.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

const useAfterChange = loadFunction(
  "src/components/land/util/use-after-change.ts",
  "useAfterChange",
  {
    useRef: react.useRef,
    useEffect: react.useEffect,
  },
);

/* ---------- the code that was there ---------- */
const WATCHED = "[data-volt]";
function oldVolt(pathname, topInset = 72) {
  const [others, setOthers] = react.useState(true);
  react.useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    const visible = new Set();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target);
          else visible.delete(e.target);
        }
        setOthers(visible.size > 0);
      },
      { rootMargin: `-${topInset}px 0px 0px 0px` },
    );
    const observeAll = () => main.querySelectorAll(WATCHED).forEach((el) => io.observe(el));
    observeAll();
    const mo = new MutationObserver(observeAll);
    mo.observe(main, { childList: true, subtree: true });
    const t = setTimeout(() => setOthers(visible.size > 0), 250);
    return () => {
      clearTimeout(t);
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname, topInset]);
  return others;
}

/* ---------- the top stack's headroom ---------- */
describe("the top stack's headroom (decideHead)", () => {
  const src = readFileSync(
    new URL("../../src/components/land/shell/top-stack-state.ts", import.meta.url),
    "utf8",
  );
  const HYSTERESIS = Number(src.match(/export const HYSTERESIS = (\d+);/)?.[1]);
  assert.ok(HYSTERESIS > 0, "HYSTERESIS not found in top-stack-state.ts");
  const decideHead = loadFunction("src/components/land/shell/top-stack-state.ts", "decideHead", {
    HYSTERESIS,
  });
  const HERO = 600; // the hero has gone under the stack past here

  /** Scroll through `ys` from the top; what <html data-head> reads after each step. */
  const run = (ys, { held = () => false, hideAfter = HERO } = {}) => {
    let state = { head: "show", last: 0, run: 0 };
    return ys.map((y, i) => {
      state = decideHead(state, y, hideAfter, held(i));
      return state.head;
    });
  };

  it("hides only on a scroll down past the hero, and shows on the way up", () => {
    assert.deepEqual(run([200, 500, 700, 900]), ["show", "show", "hide", "hide"]);
    assert.deepEqual(run([900, 870]), ["hide", "show"]);
  });

  it("never hides within the hero, however far down the visitor scrolls there", () => {
    assert.deepEqual(run([100, 300, 599]), ["show", "show", "show"]);
  });

  it("a small scroll never flips it (hysteresis in both directions)", () => {
    // down past the hero: hidden; 4 px up, 4 px down, 4 px up: still hidden
    assert.deepEqual(run([900, 896, 900, 896]), ["hide", "hide", "hide", "hide"]);
    // up: shown; 6 px down then 3 more: still shown; 2 more makes 11: hidden
    assert.deepEqual(run([900, 800, 806, 809, 811]), ["hide", "show", "show", "show", "hide"]);
  });

  it("a fast scroll up shows it at once, wherever the page is", () => {
    assert.deepEqual(run([3000, 2400]), ["hide", "show"]);
  });

  it("travel adds up across frames in one direction", () => {
    assert.deepEqual(run([900, 897, 894, 891, 888]), ["hide", "hide", "hide", "hide", "show"]);
  });

  it("stays while a menu is open or focus is inside, and hides on the next scroll down", () => {
    assert.deepEqual(run([300, 900, 1200], { held: (i) => i < 2 }), ["show", "show", "hide"]);
  });

  it("back within the hero, it shows even without an upward run", () => {
    assert.deepEqual(run([900, 500]), ["hide", "show"]);
  });
});

/* ---------- lime watch ---------- */
let obs;
let timers;
let fakeMain;
function fakeVoltPage() {
  obs = { io: [], mo: [] };
  timers = [];
  fakeMain = {
    items: [],
    querySelectorAll: () => ({ forEach: (fn) => fakeMain.items.forEach(fn) }),
  };
  globalThis.document = { getElementById: (id) => (id === "main" ? fakeMain : null) };
  globalThis.IntersectionObserver = class {
    constructor(cb, opts) {
      this.cb = cb;
      this.opts = opts;
      this.live = true;
      this.targets = new Set();
      obs.io.push(this);
    }
    observe(el) {
      this.targets.add(el);
    }
    disconnect() {
      this.live = false;
    }
  };
  globalThis.MutationObserver = class {
    constructor(cb) {
      this.cb = cb;
      this.live = true;
      obs.mo.push(this);
    }
    observe() {}
    disconnect() {
      this.live = false;
    }
  };
  globalThis.setTimeout = (fn, ms) => {
    const t = { fn, ms, live: true };
    timers.push(t);
    return t;
  };
  globalThis.clearTimeout = (t) => {
    if (t) t.live = false;
  };
}
const realTimers = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
beforeEach(() => fakeVoltPage());

function runVolt(hook, steps) {
  fakeVoltPage();
  let path = "/a";
  let inset = 72;
  const root = mount(() => hook(path, inset));
  const seen = [];
  const live = () => obs.io.filter((o) => o.live);
  const env = {
    /** The live observer reports these elements (true = on screen). */
    report: (...pairs) => {
      const o = live().at(-1);
      o.cb(pairs.map(([el, on]) => ({ target: el, isIntersecting: on })));
      root.flush();
    },
    /** The page adds a lime action (the mutation observer fires). */
    add: (el) => {
      fakeMain.items.push(el);
      for (const m of obs.mo.filter((x) => x.live)) m.cb();
    },
    settle: () => {
      for (const t of timers.filter((x) => x.live)) {
        t.live = false;
        t.fn();
      }
      root.flush();
    },
    route: (p) => {
      path = p;
      root.rerender();
    },
    inset: (n) => {
      inset = n;
      root.rerender();
    },
    unmount: () => root.unmount(),
  };
  for (const step of steps) {
    step(env);
    seen.push(root.value);
  }
  return {
    seen,
    liveIo: live().length,
    liveMo: obs.mo.filter((o) => o.live).length,
    liveTimers: timers.filter((t) => t.live).length,
    watched: live().map((o) => [...o.targets].map((t) => t.id)),
    margins: live().map((o) => o.opts.rootMargin),
  };
}

describe("useOtherVolt", () => {
  const useOtherVolt = loadFunction("src/components/land/shell/volt.ts", "useOtherVolt", {
    useState: react.useState,
    useEffect: react.useEffect,
    useRef: react.useRef,
    useAfterChange,
    WATCHED,
  });
  const a = { id: "a" };
  const b = { id: "b" };

  const same = (name, steps) =>
    it(name, () => {
      const was = runVolt(oldVolt, steps);
      const now = runVolt(useOtherVolt, steps);
      assert.deepEqual(now, was);
    });

  same("starts true, settles false on a page with no lime action", [(e) => e.settle()]);
  same("true while a lime action is on screen, false when it leaves", [
    (e) => e.add(a),
    (e) => e.report([a, true]),
    (e) => e.report([a, false]),
  ]);
  same("a route change forgets what was on screen and watches the new page", [
    (e) => e.add(a),
    (e) => e.report([a, true]),
    (e) => e.route("/b"),
    (e) => e.settle(),
    (e) => e.add(b),
    (e) => e.report([b, true]),
    (e) => e.route("/c"),
    (e) => e.report([b, false]),
  ]);
  same("a route change at once after another leaves one observer and one timer", [
    (e) => e.add(a),
    (e) => e.route("/b"),
    (e) => e.route("/c"),
  ]);
  same("the inset changing starts again, with the new margin", [
    (e) => e.add(a),
    (e) => e.report([a, true]),
    (e) => e.inset(56),
    (e) => e.report([a, true]),
  ]);
  same("the inset and the route changing together", [
    (e) => e.add(a),
    (e) => {
      e.inset(56);
      e.route("/b");
    },
    (e) => e.report([a, true]),
  ]);
  same("unmounting disconnects everything", [
    (e) => e.add(a),
    (e) => e.route("/b"),
    (e) => e.unmount(),
  ]);

  it("has no #main: nothing is watched, before or after a route change", () => {
    const old = (fn) => {
      fakeVoltPage();
      globalThis.document = { getElementById: () => null };
      let path = "/a";
      const root = mount(() => fn(path));
      path = "/b";
      root.rerender();
      return [root.value, obs.io.length, obs.mo.length];
    };
    assert.deepEqual(old(useOtherVolt), old(oldVolt));
  });
});

// leave the globals as found
globalThis.setTimeout = realTimers.setTimeout;
globalThis.clearTimeout = realTimers.clearTimeout;
