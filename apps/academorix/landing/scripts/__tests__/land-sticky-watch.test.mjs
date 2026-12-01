/*
 * The phone's sticky bars (`home/sticky-bar.tsx`, `oversight/sticky-bar.tsx`) read the page through
 * `src/components/land/sections/sticky-watch.ts` (an external store) instead of setting state inside an
 * effect (oxlint react/set-state-in-effect). This proves the store shows the bar exactly when the
 * effect-and-state code it replaced did, for the same observer entries, and that the first render
 * is "not shown".
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { createStickyWatch } from "../../src/components/land/sections/sticky-watch.ts";

/** A fake page: elements by id and an observer the test can feed. */
function fakePage(ids) {
  const els = Object.fromEntries(ids.map((id) => [id, { id }]));
  const page = {
    els,
    observed: [],
    disconnected: 0,
    cb: null,
    env: {
      getElementById: (id) => els[id] ?? null,
      observer: (cb) => {
        page.cb = cb;
        return {
          observe: (el) => page.observed.push(el.id),
          disconnect: () => {
            page.disconnected += 1;
          },
        };
      },
    },
    emit: (...entries) => page.cb(entries),
  };
  return page;
}
const entry = (el, isIntersecting, top) => ({
  target: el,
  isIntersecting,
  boundingClientRect: { top },
});

/** The code that was there: two states set by an effect, one observer, `show = heroGone && !targetOn`. */
function oldOversight(page, heroId, targetId) {
  let heroGone = false;
  let targetOn = false;
  const hero = page.env.getElementById(heroId);
  const target = targetId ? page.env.getElementById(targetId) : null;
  const io = page.env.observer((entries) => {
    for (const e of entries) {
      if (e.target === hero) heroGone = !e.isIntersecting && e.boundingClientRect.top < 0;
      else if (e.target === target) targetOn = e.isIntersecting;
    }
  });
  if (hero) io.observe(hero);
  else heroGone = true;
  if (target) io.observe(target);
  return () => heroGone && !targetOn;
}
/** The home bar: one element, the first entry only. */
function oldHome(page, watchId) {
  let show = false;
  const el = page.env.getElementById(watchId);
  if (!el) {
    show = true;
    return () => show;
  }
  const io = page.env.observer(([e]) => {
    if (e) show = !e.isIntersecting && e.boundingClientRect.top < 0;
  });
  io.observe(el);
  return () => show;
}

test("not shown before anything is observed (server and first client render)", () => {
  const page = fakePage(["hero", "form"]);
  const w = createStickyWatch(page.env, "hero", "form");
  assert.equal(w.getSnapshot(), false);
});

test("oversight bar: same value as the old effect for every hero and target state", () => {
  const steps = [
    ["hero", false, -40],
    ["form", true, 100],
    ["form", false, 900],
    ["hero", true, 10],
    ["hero", false, 300],
    ["hero", false, -1],
  ];
  const page = fakePage(["hero", "form"]);
  const old = oldOversight(page, "hero", "form");
  const oldPage = page;
  const page2 = fakePage(["hero", "form"]);
  const w = createStickyWatch(page2.env, "hero", "form");
  let notified = 0;
  const unsub = w.subscribe(() => {
    notified += 1;
  });
  assert.deepEqual(page2.observed, oldPage.observed);
  for (const [id, on, top] of steps) {
    oldPage.emit(entry(oldPage.els[id], on, top));
    page2.emit(entry(page2.els[id], on, top));
    assert.equal(w.getSnapshot(), old(), `after ${id} ${on} ${top}`);
  }
  // a batch with both elements
  oldPage.emit(entry(oldPage.els.hero, false, -5), entry(oldPage.els.form, false, 900));
  page2.emit(entry(page2.els.hero, false, -5), entry(page2.els.form, false, 900));
  assert.equal(w.getSnapshot(), old());
  assert.equal(w.getSnapshot(), true);
  assert.ok(notified > 0);
  unsub();
  assert.equal(page2.disconnected, 1);
});

test("oversight bar: a missing hero counts as scrolled away, a missing target is never on screen", () => {
  const page = fakePage(["form"]);
  const old = oldOversight(page, "hero", "form");
  const page2 = fakePage(["form"]);
  const w = createStickyWatch(page2.env, "hero", "form");
  let notified = 0;
  w.subscribe(() => {
    notified += 1;
  });
  assert.equal(w.getSnapshot(), old());
  assert.equal(w.getSnapshot(), true);
  assert.equal(notified, 1);
  page.emit(entry(page.els.form, true, 0));
  page2.emit(entry(page2.els.form, true, 0));
  assert.equal(w.getSnapshot(), old());
  assert.equal(w.getSnapshot(), false);
});

test("home bar: same value as the old effect, a missing element shows at once", () => {
  const page = fakePage(["hero"]);
  const old = oldHome(page, "hero");
  const page2 = fakePage(["hero"]);
  const w = createStickyWatch(page2.env, "hero", null, true);
  w.subscribe(() => {});
  for (const [on, top] of [
    [true, 20],
    [false, -10],
    [false, 50],
    [true, -3],
  ]) {
    page.emit(entry(page.els.hero, on, top));
    page2.emit(entry(page2.els.hero, on, top));
    assert.equal(w.getSnapshot(), old(), `${on} ${top}`);
  }
  // a batch: only the first entry counts
  page.emit(entry(page.els.hero, true, 0), entry(page.els.hero, false, -9));
  page2.emit(entry(page2.els.hero, true, 0), entry(page2.els.hero, false, -9));
  assert.equal(w.getSnapshot(), old());
  const none = fakePage([]);
  const oldNone = oldHome(none, "hero");
  const wn = createStickyWatch(none.env, "hero", null, true);
  wn.subscribe(() => {});
  assert.equal(wn.getSnapshot(), oldNone());
  assert.equal(wn.getSnapshot(), true);
});

test("footer legal line (ACA-2360): the bar steps aside while it, or any other target, is on screen", () => {
  const page = fakePage(["hero", "form", "ld-foot-legal"]);
  const w = createStickyWatch(page.env, "hero", ["form", "ld-foot-legal"]);
  w.subscribe(() => {});
  assert.deepEqual(page.observed, ["hero", "form", "ld-foot-legal"]);
  page.emit(entry(page.els.hero, false, -40));
  assert.equal(w.getSnapshot(), true);
  page.emit(entry(page.els["ld-foot-legal"], true, 700));
  assert.equal(w.getSnapshot(), false, "legal line in view: hidden");
  page.emit(entry(page.els.form, true, 100));
  page.emit(entry(page.els["ld-foot-legal"], false, 900));
  assert.equal(w.getSnapshot(), false, "form still on screen: hidden");
  page.emit(entry(page.els.form, false, 900));
  assert.equal(w.getSnapshot(), true, "neither on screen: shown");
});

test("footer legal line (ACA-2360): a page without a footer still shows the bar", () => {
  const page = fakePage(["hero"]);
  const w = createStickyWatch(page.env, "hero", ["ld-foot-legal"]);
  w.subscribe(() => {});
  assert.deepEqual(page.observed, ["hero"]);
  page.emit(entry(page.els.hero, false, -1));
  assert.equal(w.getSnapshot(), true);
});
