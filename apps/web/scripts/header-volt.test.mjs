/*
 * Behaviour pin for `useHeaderVolt` (components/land/shell/header.tsx): the header's lime action
 * steps down while a product bar is pinned (`html[data-pbar-stuck]`) or the page has its own lime
 * action on screen. The pinned-bar read follows the attribute through a MutationObserver, so it
 * needs no re-run on a route change (the route was an extra dependency, oxlint
 * react/exhaustive-effect-dependencies): the answer tracks the attribute across route changes
 * and the observer is created once and disconnected on unmount. The hook text is cut out of the
 * header and run on scripts/lib/hook-harness.mjs with a fake <html> and observer.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadFunction, mount, react } from "./lib/hook-harness.mjs";

let attrs;
let observers;
let others;
function fakePage() {
  attrs = new Set();
  observers = [];
  globalThis.document = {
    documentElement: {
      hasAttribute: (n) => attrs.has(n),
    },
  };
  globalThis.MutationObserver = class {
    constructor(fn) {
      this.fn = fn;
      this.live = true;
      observers.push(this);
    }
    observe() {}
    disconnect() {
      this.live = false;
    }
  };
}
/** The pinned bar sets or clears its attribute: the observer tells the hook. */
const setPinned = (on) => {
  if (on) attrs.add("data-pbar-stuck");
  else attrs.delete("data-pbar-stuck");
  for (const o of observers.filter((x) => x.live)) o.fn();
};

const useHeaderVolt = () =>
  loadFunction("components/land/shell/header.tsx", "useHeaderVolt", {
    useState: react.useState,
    useEffect: react.useEffect,
    useOtherVolt: () => others,
  });

describe("useHeaderVolt", () => {
  it("is true when nothing else carries the lime action", () => {
    fakePage();
    others = false;
    const hook = useHeaderVolt();
    assert.equal(mount(() => hook("/")).value, true);
  });

  it("steps down while the page's own lime action is on screen", () => {
    fakePage();
    others = true;
    const hook = useHeaderVolt();
    assert.equal(mount(() => hook("/")).value, false);
  });

  it("follows the pinned bar's attribute, across route changes", () => {
    fakePage();
    others = false;
    const hook = useHeaderVolt();
    let path = "/pricing";
    const root = mount(() => hook(path));
    assert.equal(root.value, true);

    setPinned(true);
    root.flush();
    assert.equal(root.value, false);

    path = "/features";
    root.rerender();
    assert.equal(root.value, false, "still pinned on the next page");
    assert.equal(observers.length, 1, "one observer serves every page");

    setPinned(false);
    root.flush();
    assert.equal(root.value, true);

    path = "/about";
    root.rerender();
    setPinned(true);
    root.flush();
    assert.equal(root.value, false);
  });

  it("reads an attribute that is already there when it mounts", () => {
    fakePage();
    others = false;
    attrs.add("data-pbar-stuck");
    const hook = useHeaderVolt();
    assert.equal(mount(() => hook("/")).value, false);
  });

  it("stops watching when it unmounts", () => {
    fakePage();
    others = false;
    const hook = useHeaderVolt();
    const root = mount(() => hook("/"));
    root.unmount();
    assert.equal(observers.filter((o) => o.live).length, 0);
  });
});
