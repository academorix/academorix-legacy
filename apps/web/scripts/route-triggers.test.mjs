/*
 * Behaviour pins for the shell hooks that listed the route as an effect dependency only to start
 * again on a route change (oxlint react/exhaustive-effect-dependencies): the header's headroom
 * (`useHeadroom`, components/land/shell/header.tsx) and the lime-action watch (`useOtherVolt`,
 * components/land/shell/volt.ts). They now keep one effect and restart it through
 * `useAfterChange` (components/land/util/use-after-change.ts). The old hooks are copied here
 * word for word; each case runs old and new on the same fake page and the same events and compares
 * what the visitor and the page can see. The new hooks' text is cut out of the source and run on
 * scripts/lib/hook-harness.mjs.
 *
 * The headroom has two rules of its own since (owner, 25 Nov, ACA-2380 and ACA-2352), pinned below
 * the old-versus-new cases (which run on a page with no pinned bar and no sub-nav scroll, where the
 * two hooks still behave the same): the page's own scroll to a section (`<html data-nav-scroll>`,
 * shell/section-scroll.ts) never moves the header, and while a page bar is pinned
 * (`<html data-pbar-stuck>`) an upward scroll brings the header back only in the top zone.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";

import { loadFunction, mount, react } from "./lib/hook-harness.mjs";

const useAfterChange = loadFunction("components/land/util/use-after-change.ts", "useAfterChange", {
  useRef: react.useRef,
  useEffect: react.useEffect,
});

/* The headroom's new inputs come from the real shell/section-scroll.ts, so the hook runs against them. */
const NAV_SCROLL_END = readFileSync(
  new URL("../components/land/shell/section-scroll.ts", import.meta.url),
  "utf8",
).match(/export const NAV_SCROLL_END = "([^"]+)"/)?.[1];
assert.ok(NAV_SCROLL_END, "NAV_SCROLL_END not found in section-scroll.ts");
const navScrolling = loadFunction("components/land/shell/section-scroll.ts", "navScrolling");

/* ---------- the code that was there ---------- */
const HIDE_AFTER = 80;
function oldHeadroom(headRef, pathname) {
  react.useEffect(() => {
    const html = document.documentElement;
    let last = window.scrollY;
    let frame = 0;
    const set = (v) => {
      if (html.dataset.head !== v) html.dataset.head = v;
    };
    const held = () => {
      const head = headRef.current;
      if (!head) return false;
      return (
        head.matches(":focus-within") ||
        head.querySelector('[data-top][aria-expanded="true"], dialog[open]') !== null
      );
    };
    const read = () => {
      frame = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (y < 0 || y > max + 1) return;
      const dy = y - last;
      last = y;
      if (y <= HIDE_AFTER) set("show");
      else if (dy < 0) set("show");
      else if (dy > 0 && !held()) set("hide");
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    last = window.scrollY;
    set("show");
    const onFocus = () => set("show");
    const head = headRef.current;
    window.addEventListener("scroll", onScroll, { passive: true });
    head?.addEventListener("focusin", onFocus);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      head?.removeEventListener("focusin", onFocus);
      delete html.dataset.head;
    };
  }, [headRef, pathname]);
}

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

/* ---------- headroom ---------- */
let trace;
let page;
function fakeHeadroomPage() {
  trace = [];
  const state = {
    scrollY: 0,
    scrollHeight: 5000,
    frames: [],
    nextFrame: 1,
    listeners: [],
    html: new Set(),
  };
  const attrs = {};
  const dataset = new Proxy(attrs, {
    set(t, k, v) {
      trace.push(`set ${k}=${v}`);
      t[k] = v;
      return true;
    },
    deleteProperty(t, k) {
      trace.push(`delete ${k}`);
      delete t[k];
      return true;
    },
  });
  globalThis.window = {
    get scrollY() {
      return state.scrollY;
    },
    innerHeight: 800,
    addEventListener: (type, fn) => state.listeners.push([type, fn]),
    removeEventListener: (type, fn) => {
      state.listeners = state.listeners.filter(([t, f]) => !(t === type && f === fn));
    },
  };
  globalThis.document = {
    documentElement: {
      dataset,
      scrollHeight: state.scrollHeight,
      hasAttribute: (n) => state.html.has(n),
    },
  };
  globalThis.requestAnimationFrame = (fn) => {
    const id = state.nextFrame++;
    state.frames.push([id, fn]);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    trace.push(`cancel frame`);
    state.frames = state.frames.filter(([i]) => i !== id);
  };
  const head = {
    focusIn: [],
    matches: () => false,
    querySelector: () => null,
    addEventListener: (t, fn) => head.focusIn.push(fn),
    removeEventListener: (t, fn) => (head.focusIn = head.focusIn.filter((f) => f !== fn)),
  };
  state.head = head;
  state.attrs = attrs;
  state.scrollTo = (y) => {
    state.scrollY = y;
    for (const [, fn] of state.listeners.filter(([type]) => type === "scroll")) fn();
  };
  state.frame = () => {
    const [f] = state.frames.splice(0, 1);
    f?.[1]();
  };
  return state;
}

/** One run: a script of steps on a fresh page; what it saw. */
function runHeadroom(hook, steps) {
  page = fakeHeadroomPage();
  const ref = { current: page.head };
  let path = "/a";
  const root = mount(() => hook(ref, path));
  const seen = [];
  const env = {
    scrollTo: (y) => page.scrollTo(y),
    frame: () => page.frame(),
    route: (p) => {
      path = p;
      root.rerender();
    },
    focusIn: () => page.head.focusIn.forEach((f) => f()),
    unmount: () => root.unmount(),
    // a page bar pins or lets go (product-bar-client.tsx, the add-on navigation)
    pin: (on) => (on ? page.html.add("data-pbar-stuck") : page.html.delete("data-pbar-stuck")),
    // a sub-nav press starts the page's own scroll, and it ends (section-scroll.ts)
    navStart: () => page.html.add("data-nav-scroll"),
    navEnd: () => {
      page.html.delete("data-nav-scroll");
      for (const [, fn] of page.listeners.filter(([type]) => type === NAV_SCROLL_END)) fn();
    },
  };
  for (const step of steps) {
    step(env);
    seen.push(page.attrs.head ?? null);
  }
  return {
    seen,
    trace: [...trace],
    // the scroll listeners (the old hook's only ones) and the sub-nav end listener (the new hook's)
    listeners: page.listeners.filter(([type]) => type === "scroll").length,
    navEnd: page.listeners.filter(([type]) => type === NAV_SCROLL_END).length,
    focus: page.head.focusIn.length,
  };
}

describe("useHeadroom", () => {
  const useHeadroom = loadFunction("components/land/shell/header.tsx", "useHeadroom", {
    useRef: react.useRef,
    useEffect: react.useEffect,
    useAfterChange,
    HIDE_AFTER,
    NAV_SCROLL_END,
    navScrolling,
  });

  const same = (name, steps) =>
    it(name, () => {
      const was = runHeadroom(oldHeadroom, steps);
      const now = runHeadroom(useHeadroom, steps);
      assert.deepEqual(now.seen, was.seen, "what <html data-head> reads after each step");
      assert.deepEqual(now.trace, was.trace, "every write to and delete of data-head");
      assert.equal(now.listeners, was.listeners);
      assert.equal(now.focus, was.focus);
    });

  const down = (y) => (e) => {
    e.scrollTo(y);
    e.frame();
  };

  same("shows at the top, hides on the way down, shows on the way up", [
    (e) => e.scrollTo(0),
    down(300),
    down(500),
    down(200),
  ]);
  same("a route change brings the header back and starts reading from the new place", [
    down(400),
    (e) => e.route("/b"),
    down(300),
    down(600),
    (e) => e.route("/c"),
    down(900),
  ]);
  same("a frame waiting at the route change is dropped", [
    (e) => e.scrollTo(300),
    (e) => e.route("/b"),
    (e) => e.frame(),
    down(700),
  ]);
  same("focus into the header shows it, before and after a route change", [
    down(400),
    (e) => e.focusIn(),
    down(800),
    (e) => e.route("/b"),
    down(900),
    (e) => e.focusIn(),
  ]);
  same("a rerender on the same route changes nothing", [
    down(400),
    (e) => e.route("/a"),
    down(700),
  ]);
  same("unmounting removes the attribute and the listeners", [
    down(400),
    (e) => e.route("/b"),
    (e) => e.unmount(),
  ]);

  it("attaches its listeners once, however often the route changes", () => {
    const now = runHeadroom(useHeadroom, [
      (e) => e.route("/b"),
      (e) => e.route("/c"),
      (e) => e.route("/d"),
    ]);
    assert.equal(now.listeners, 1);
    assert.equal(now.navEnd, 1);
    assert.equal(now.focus, 1);
  });

  it("the page's own scroll to a section never moves the header, up or down", () => {
    const now = runHeadroom(useHeadroom, [
      down(800), // the visitor scrolled down: hidden
      (e) => e.navStart(), // a press on an EARLIER topic: the page scrolls up by itself
      down(500),
      down(300),
      (e) => e.navEnd(), // arrived: the next direction is read from here
      down(320), // the visitor goes on down: still hidden
      (e) => e.navStart(), // a press on a later topic
      down(1600),
      (e) => e.navEnd(),
      down(1500), // the visitor's own scroll up, no bar pinned: the header comes back
    ]);
    assert.deepEqual(now.seen, [
      "hide",
      "hide",
      "hide",
      "hide",
      "hide",
      "hide",
      "hide",
      "hide",
      "hide",
      "show",
    ]);
    assert.equal(now.navEnd, 1);
  });

  it("while a page bar is pinned, scrolling up brings the header back only in the top zone", () => {
    const now = runHeadroom(useHeadroom, [
      (e) => e.pin(true),
      down(900), // hidden
      down(600), // up in the middle of the page: the bar stays alone
      down(200), // still above the top zone (80 px here)
      down(60), // past the bar's start: the header is back
      down(400), // down again: hidden
      (e) => e.pin(false), // the bar lets go (an add-on page's navigation above its action row)
      down(300), // an upward scroll with no bar pinned: back at once
    ]);
    assert.deepEqual(now.seen, ["show", "hide", "hide", "hide", "show", "hide", "hide", "show"]);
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
  const useOtherVolt = loadFunction("components/land/shell/volt.ts", "useOtherVolt", {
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
