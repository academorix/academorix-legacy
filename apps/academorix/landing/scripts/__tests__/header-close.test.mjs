/*
 * Behaviour pin for the header menu's close on a route change (src/components/land/shell/header.tsx).
 * It used to be an effect that called `close` (state set inside an effect, oxlint
 * react/set-state-in-effect); now the open menu is reset while rendering and what the refs hold (a
 * waiting hover timer, the pinned flag) is dropped after the commit through `useAfterChange`.
 * The old effect is copied here word for word; both run on scripts/functions/hook-harness.function.mjs with the
 * same sequence of presses, hovers and route changes, and what the visitor can see and what the
 * next hover would do (open, pinned flag, timers cleared) is compared. The new code is cut out of
 * the component's source.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { describe, it } from "node:test";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

const useAfterChange = loadFunction(
  "src/components/land/util/use-after-change.ts",
  "useAfterChange",
  {
    useRef: react.useRef,
    useEffect: react.useEffect,
  },
);

const src = readFileSync(
  new URL("../../src/components/land/shell/header.tsx", import.meta.url),
  "utf8",
);
const start = src.indexOf("  const close = useCallback(");
const end = src.indexOf("  const clear = () => {", start);
assert.ok(start > 0 && end > start, "the close and its route-change effect were not found");

const wrap = (body) =>
  new Function(
    "useState",
    "useRef",
    "useCallback",
    "useEffect",
    "useAfterChange",
    `${stripTypeScriptTypes(
      `function useMenu(pathname) {
  const [open, setOpen] = useState<string | null>(null);
  const pinned = useRef(false);
  const timer = useRef<any>(null);
${body}
  return { open, setOpen, pinned, timer, close };
}`,
    )}\nreturn useMenu;`,
  )(react.useState, react.useRef, react.useCallback, react.useEffect, useAfterChange);

const useNew = wrap(src.slice(start, end));
const useOld = wrap(`  const close = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    pinned.current = false;
    setOpen(null);
  }, []);

  useEffect(() => close(), [pathname, close]);
`);

let cleared;
const realClearTimeout = globalThis.clearTimeout;
function run(hook, steps) {
  cleared = [];
  globalThis.clearTimeout = (t) => cleared.push(t.id);
  let path = "/a";
  const closes = new Set();
  const root = mount(() => {
    const m = hook(path);
    closes.add(m.close);
    return m;
  });
  const seen = [];
  const env = {
    /** A press pins a menu open. */
    press: (key) => {
      const m = root.value;
      m.pinned.current = true;
      m.setOpen(key);
      root.flush();
    },
    /** A hover rests on a trigger: a timer waits to open it. */
    hover: (id) => {
      root.value.timer.current = { id };
    },
    close: () => {
      root.value.close();
      root.flush();
    },
    route: (p) => {
      path = p;
      root.rerender();
    },
  };
  for (const step of steps) {
    step(env);
    const m = root.value;
    seen.push([m.open, m.pinned.current, m.timer.current?.id ?? null, [...cleared]]);
  }
  globalThis.clearTimeout = realClearTimeout;
  return { seen, closes: closes.size };
}

describe("the header menu on a route change", () => {
  const same = (name, steps) =>
    it(name, () => {
      const was = run(useOld, steps);
      const now = run(useNew, steps);
      assert.deepEqual(now.seen, was.seen);
      assert.equal(now.closes, 1, "close keeps one identity");
      assert.equal(was.closes, 1);
    });

  same("starts closed and unpinned", [() => {}]);
  same("a pinned menu closes when the route changes, and the pin is dropped", [
    (e) => e.press("product"),
    (e) => e.route("/b"),
  ]);
  same("a waiting hover timer is cleared by a route change", [
    (e) => e.hover(1),
    (e) => e.route("/b"),
  ]);
  same("a menu open by hover with a timer waiting to close it", [
    (e) => e.press("product"),
    (e) => e.hover(2),
    (e) => e.route("/b"),
  ]);
  same("a rerender on the same route leaves an open menu alone", [
    (e) => e.press("product"),
    (e) => e.route("/a"),
  ]);
  same("each route change closes what was opened on the page before", [
    (e) => e.press("product"),
    (e) => e.route("/b"),
    (e) => e.press("learn"),
    (e) => e.route("/c"),
    (e) => e.route("/c"),
  ]);
  same("close() from an outside press still closes, clears and unpins", [
    (e) => e.press("product"),
    (e) => e.hover(3),
    (e) => e.close(),
    (e) => e.route("/b"),
  ]);
});

/*
 * A chosen link closes a header menu even when no route change follows (a link to the page being
 * read, or a hash): `chosenLink` (src/components/land/util/menu-link.ts) decides which presses choose a
 * link inside the menu (ACA-2443).
 */
describe("a link chosen in a header menu", () => {
  const chosenLink = loadFunction("src/components/land/util/menu-link.ts", "chosenLink");
  const link = { tag: "a" };
  const menu = { contains: (n) => n === link };
  const inLink = { closest: (sel) => (sel === "a[href]" ? link : null) };
  const press = (over = {}) => ({
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    target: inLink,
    ...over,
  });

  it("a plain press on a link in the menu chooses it", () => {
    assert.equal(chosenLink(press(), menu), link);
  });
  it("a press that opens a new tab or window chooses nothing (the menu stays as it was)", () => {
    for (const k of ["metaKey", "ctrlKey", "shiftKey", "altKey"]) {
      assert.equal(chosenLink(press({ [k]: true }), menu), null, k);
    }
    assert.equal(chosenLink(press({ button: 1 }), menu), null, "middle button");
  });
  it("a press off a link, or on a link outside the menu, chooses nothing", () => {
    assert.equal(chosenLink(press({ target: { closest: () => null } }), menu), null);
    assert.equal(chosenLink(press({ target: { closest: () => ({}) } }), menu), null);
    assert.equal(chosenLink(press({ target: null }), menu), null);
    assert.equal(chosenLink(press(), null), null, "no menu");
  });
});
