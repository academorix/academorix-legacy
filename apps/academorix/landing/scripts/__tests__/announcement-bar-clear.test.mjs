/*
 * Behaviour pin for the announcement bar's hiding attribute (components/land/shell/
 * announcement-bar-client.tsx). The page's inline script sets `data-annc-off` on <html> only for a
 * bar the visitor closed (so the bar is hidden before paint); the client removes it as soon as
 * the bar to show is a different one. The effect depends on `hidden` alone (the bar's key was an
 * extra dependency, oxlint react/exhaustive-effect-dependencies): the attribute is gone whenever
 * the bar is shown, stays while it is hidden, and a new key under a shown bar changes nothing.
 * The effect text is cut out of the component and run on scripts/functions/hook-harness.function.mjs.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { describe, it } from "node:test";

import { mount, react } from "../functions/hook-harness.function.mjs";

const src = readFileSync(
  new URL("../../src/components/land/shell/announcement-bar-client.tsx", import.meta.url),
  "utf8",
);
const start = src.indexOf("  useEffect(() => {\n    if (!hidden) document.documentElement");
const end = src.indexOf("  }, [", start);
assert.ok(start > 0 && end > start, "the attribute effect was not found in the announcement bar");
const close = src.indexOf(");", end) + 2;
const js = stripTypeScriptTypes(
  `function useClear(hidden, key, ANNOUNCEMENT_OFF_ATTR) {\n${src.slice(start, close)}\n}`,
);
const useClear = new Function("useEffect", `${js}\nreturn useClear;`)(react.useEffect);

const ATTR = "data-annc-off";

function page() {
  const attrs = new Set([ATTR]); // the inline script hid the closed bar
  globalThis.document = {
    documentElement: { removeAttribute: (n) => attrs.delete(n) },
  };
  return attrs;
}

describe("the announcement bar's hiding attribute", () => {
  it("stays while the closed bar is hidden, even if its key changes", () => {
    const attrs = page();
    const hidden = true;
    let key = "a";
    const root = mount(() => useClear(hidden, key, ATTR));
    assert.ok(attrs.has(ATTR));
    key = "b";
    root.rerender();
    assert.ok(attrs.has(ATTR));
  });

  it("is removed when another bar is to be shown, and stays removed under new keys", () => {
    const attrs = page();
    let hidden = true;
    let key = "a";
    const root = mount(() => useClear(hidden, key, ATTR));
    hidden = false;
    key = "b";
    root.rerender();
    assert.equal(attrs.has(ATTR), false);
    key = "c";
    root.rerender();
    key = "d";
    root.rerender();
    assert.equal(attrs.has(ATTR), false);
  });

  it("is removed on the first render when the bar shows at once", () => {
    const attrs = page();
    mount(() => useClear(false, "a", ATTR));
    assert.equal(attrs.has(ATTR), false);
  });
});
