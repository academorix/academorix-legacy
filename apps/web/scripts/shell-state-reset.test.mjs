/*
 * Behaviour pins for the shell hooks whose "set state inside an effect" was replaced by deriving
 * the value while rendering (oxlint react/set-state-in-effect). The hook text is cut out of its
 * source and run on the small hook runtime in scripts/lib/hook-harness.mjs, so what is proved is
 * the code that ships:
 *   - `useStageTone` (components/land/shell/stage-tone.ts): null while the bar rests, the tone of
 *     the stage under it once it is stuck, null again as soon as it lets go, never a stale tone.
 *   - the pinned product bar's `settled` flag (components/land/shell/product-bar-client.tsx): false
 *     while the bar rests, true two frames after it pins, false again the moment it lets go (so a
 *     bar that pins a second time never starts in its slid place).
 *   - the phone menu's close on a route change (components/land/shell/mobile-menu.tsx).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { beforeEach, describe, it } from "node:test";

import { loadFunction, mount, react } from "./lib/hook-harness.mjs";

/* A tiny page: listeners, frames and the stage under the bar. */
let listeners;
let frames;
let tone;
beforeEach(() => {
  listeners = new Map();
  frames = [];
  tone = "dark";
  const stage = (t) => ({ matches: (sel) => sel.includes(".dark") && t === "dark" });
  const under = { closest: (sel) => (sel.includes(".dark") ? stage(tone) : null) };
  globalThis.window = {
    innerWidth: 1000,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
  };
  globalThis.document = {
    documentElement: {},
    body: {},
    elementsFromPoint: () => [under],
  };
  globalThis.requestAnimationFrame = (fn) => frames.push(fn);
  globalThis.cancelAnimationFrame = () => {};
});

const nextFrame = () => frames.shift()?.(0);

describe("useStageTone", () => {
  const useStageTone = loadFunction("components/land/shell/stage-tone.ts", "useStageTone", {
    useEffect: react.useEffect,
    useState: react.useState,
  });
  const bar = { getBoundingClientRect: () => ({ top: 0, height: 56 }), contains: () => false };
  const ref = { current: bar };

  it("reads nothing while the bar rests, and the tone of the stage once it is stuck", () => {
    let active = false;
    const seen = [];
    const root = mount(() => {
      const v = useStageTone(ref, active);
      seen.push(v);
      return v;
    });
    assert.equal(root.value, null);
    assert.equal(listeners.size, 0);

    active = true;
    root.rerender();
    assert.equal(root.value, "dark");
    assert.deepEqual([...listeners.keys()].sort(), ["resize", "scroll"]);
  });

  it("follows the stage under the bar while it scrolls", () => {
    const root = mount(() => useStageTone(ref, true));
    assert.equal(root.value, "dark");
    tone = "light";
    listeners.get("scroll")();
    nextFrame();
    root.flush();
    assert.equal(root.value, "light");
  });

  it("is null the moment the bar lets go, and reads again when it pins a second time", () => {
    let active = true;
    const seen = [];
    const root = mount(() => {
      const v = useStageTone(ref, active);
      seen.push([active, v]);
      return v;
    });
    assert.equal(root.value, "dark");

    active = false;
    root.rerender();
    assert.equal(root.value, null);
    assert.equal(listeners.size, 0, "listeners are removed when the bar lets go");

    seen.length = 0;
    tone = "light";
    active = true;
    root.rerender();
    assert.equal(seen[0][1], null, "the first render of a new pin never shows the old tone");
    assert.equal(root.value, "light");
  });

  it("removes its listeners when it unmounts", () => {
    const root = mount(() => useStageTone(ref, true));
    assert.equal(listeners.size, 2);
    root.unmount();
    assert.equal(listeners.size, 0);
  });
});

describe("the product bar's settled flag", () => {
  /** The flag's own state and effect, cut out of the bar (it is inline in the component). */
  const src = readFileSync(
    new URL("../components/land/shell/product-bar-client.tsx", import.meta.url),
    "utf8",
  );
  const start = src.indexOf("const [settled, setSettled] = useState(false);");
  const end = src.indexOf("}, [stuck]);", start);
  assert.ok(start > 0 && end > start, "the settled flag was not found in the product bar");
  const body = `${src.slice(start, end + "}, [stuck]);".length)}\nreturn settled;`;
  const useSettled = new Function("useState", "useEffect", "stuck", body);

  it("is false at rest, true two frames after the bar pins, false again when it lets go", () => {
    let stuck = false;
    const seen = [];
    const root = mount(() => {
      const v = useSettled(react.useState, react.useEffect, stuck);
      seen.push([stuck, v]);
      return v;
    });
    assert.equal(root.value, false);

    stuck = true;
    root.rerender();
    assert.equal(root.value, false, "not settled in the frame it pins");
    nextFrame();
    nextFrame();
    root.flush();
    assert.equal(root.value, true);

    stuck = false;
    root.rerender();
    assert.equal(root.value, false);

    // Pin again: the first render must not start settled.
    seen.length = 0;
    stuck = true;
    root.rerender();
    assert.equal(seen[0][1], false, "a second pin starts un-settled");
    nextFrame();
    nextFrame();
    root.flush();
    assert.equal(root.value, true);
  });
});

describe("the phone menu", () => {
  /** The menu's open state, its dialog effect and its route-change close, cut out of the component. */
  const src = readFileSync(
    new URL("../components/land/shell/mobile-menu.tsx", import.meta.url),
    "utf8",
  );
  const start = src.indexOf("const [open, setOpen] = useState(false);");
  const end = src.indexOf("// The panels are rendered on the server", start);
  assert.ok(start > 0 && end > start, "the menu state was not found in the phone menu");
  const slice = src
    .slice(start, end)
    .split("\n")
    .filter((l) => !l.includes("useSiteCopy()") && !l.includes("const action ="))
    .join("\n");
  const js = stripTypeScriptTypes(
    `function useMenu(pathname) {\n${slice}\nreturn { open, setOpen, dialog };\n}`,
  );
  const useMenu = new Function("useState", "useRef", "useEffect", `${js}\nreturn useMenu;`)(
    react.useState,
    react.useRef,
    react.useEffect,
  );

  const fakeDialog = () => {
    const d = {
      open: false,
      shows: 0,
      closes: 0,
      showModal() {
        d.open = true;
        d.shows++;
      },
      close() {
        d.open = false;
        d.closes++;
      },
    };
    return d;
  };

  it("opens its dialog when opened and closes it when closed", () => {
    const path = "/pricing";
    const d = fakeDialog();
    const root = mount(() => {
      const m = useMenu(path);
      m.dialog.current = d;
      return m;
    });
    assert.equal(root.value.open, false);
    assert.equal(d.shows, 0);

    root.value.setOpen(true);
    root.flush();
    assert.equal(root.value.open, true);
    assert.equal(d.open, true);

    root.value.setOpen(false);
    root.flush();
    assert.equal(d.open, false);
  });

  it("closes on a route change, closing the dialog with it, and stays closed otherwise", () => {
    let path = "/pricing";
    const d = fakeDialog();
    const root = mount(() => {
      const m = useMenu(path);
      m.dialog.current = d;
      return m;
    });
    root.value.setOpen(true);
    root.flush();
    assert.equal(d.open, true);

    root.rerender();
    assert.equal(root.value.open, true, "the same page keeps it open");

    path = "/features";
    root.rerender();
    assert.equal(root.value.open, false);
    assert.equal(d.open, false);
    assert.equal(d.closes, 1);

    path = "/about";
    root.rerender();
    assert.equal(root.value.open, false);
    assert.equal(d.closes, 1, "a route change with the menu shut does nothing");
  });
});
