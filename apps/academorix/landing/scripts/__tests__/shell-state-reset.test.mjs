/*
 * Behaviour pins for the shell hooks whose "set state inside an effect" was replaced by deriving
 * the value while rendering (oxlint react/set-state-in-effect). The hook text is cut out of its
 * source and run on the small hook runtime in scripts/functions/hook-harness.function.mjs, so what is proved is
 * the code that ships:
 *   - `toneOf` (src/components/land/shell/top-stack-state.ts), which replaced each bar's own stage
 *     reading (`useStageTone`, ACA-2449): the nearer of a section's `data-tone` and its `.dark` /
 *     `.light` scope decides the tone under the top stack; form tones (`data-tone="ok"`) never count.
 *   - the pinned product bar's `settled` flag (src/components/land/shell/product-bar-client.tsx): false
 *     while the bar rests, true two frames after it pins, false again the moment it lets go (so a
 *     bar that pins a second time never starts in its slid place).
 *   - the phone menu's close on a route change (src/components/land/shell/mobile-menu.tsx).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { beforeEach, describe, it } from "node:test";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

/* A tiny page: listeners and frames. */
let listeners;
let frames;
beforeEach(() => {
  listeners = new Map();
  frames = [];
  globalThis.window = {
    innerWidth: 1000,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
  };
  globalThis.document = { documentElement: {}, body: {} };
  globalThis.requestAnimationFrame = (fn) => frames.push(fn);
  globalThis.cancelAnimationFrame = () => {};
});

const nextFrame = () => frames.shift()?.(0);

describe("toneOf", () => {
  const src = readFileSync(
    new URL("../../src/components/land/shell/top-stack-state.ts", import.meta.url),
    "utf8",
  );
  const MARKED = src.match(/const MARKED = '([^']+)';/)?.[1];
  assert.ok(MARKED, "MARKED not found in top-stack-state.ts");
  const toneOf = loadFunction("src/components/land/shell/top-stack-state.ts", "toneOf", { MARKED });

  /** A fake element: its classes and attributes, under `parent`. */
  const node = (parent, { cls = [], attrs = {} } = {}) => {
    const el = {
      parent,
      getAttribute: (n) => attrs[n] ?? null,
      matches: (sel) =>
        sel.split(",").some((one) => {
          const t = one.trim();
          if (t.startsWith(".")) return cls.includes(t.slice(1));
          const m = t.match(/^\[([\w-]+)(?:=["']([^"']+)["'])?\]$/);
          return Boolean(m && m[1] in attrs && (m[2] === undefined || attrs[m[1]] === m[2]));
        }),
      closest(sel) {
        for (let at = el; at; at = at.parent) if (at.matches(sel)) return at;
        return null;
      },
      contains(other) {
        for (let at = other; at; at = at.parent) if (at === el) return true;
        return false;
      },
    };
    return el;
  };

  it("a section's own data-tone wins over the page theme around it", () => {
    const html = node(null, { cls: ["dark"] });
    const sec = node(html, { attrs: { "data-tone": "light" } });
    assert.equal(toneOf(sec), "light");
    const photo = node(html, { attrs: { "data-tone": "media" } });
    assert.equal(toneOf(node(photo)), "media");
  });

  it("without data-tone, the .dark / .light scope decides; light when nothing says", () => {
    const html = node(null);
    assert.equal(toneOf(node(html)), "light");
    const band = node(html, { cls: ["dark", "ld-band"] });
    assert.equal(toneOf(node(band)), "dark");
    const darkPage = node(null, { attrs: { "data-theme": "dark" } });
    assert.equal(toneOf(node(darkPage)), "dark");
  });

  it("a nearer .light band inside a marked dark section is light", () => {
    const html = node(null);
    const marked = node(html, { attrs: { "data-tone": "dark" } });
    const inner = node(marked, { cls: ["light"] });
    assert.equal(toneOf(node(inner)), "light");
  });

  it("a form status tone is not a section tone", () => {
    const html = node(null, { cls: ["dark"] });
    const banner = node(html, { attrs: { "data-tone": "ok" } });
    assert.equal(toneOf(banner), "dark");
  });
});

describe("the product bar's settled flag", () => {
  /** The flag's own state and effect, cut out of the bar (it is inline in the component). */
  const src = readFileSync(
    new URL("../../src/components/land/shell/product-bar-client.tsx", import.meta.url),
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
  /** The menu's open state and its route-change close, cut out of the component. */
  const src = readFileSync(
    new URL("../../src/components/land/shell/mobile-menu.tsx", import.meta.url),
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
    `function useMenu(pathname) {\n${slice}\nreturn { open, setOpen };\n}`,
  );
  const useMenu = new Function("useState", `${js}\nreturn useMenu;`)(react.useState);

  it("is open when opened and shut when closed (the Modal follows `isOpen`)", () => {
    const root = mount(() => useMenu("/pricing"));
    assert.equal(root.value.open, false);

    root.value.setOpen(true);
    root.flush();
    assert.equal(root.value.open, true);

    root.value.setOpen(false);
    root.flush();
    assert.equal(root.value.open, false);
  });

  it("closes on a route change and stays closed otherwise", () => {
    let path = "/pricing";
    const root = mount(() => useMenu(path));
    root.value.setOpen(true);
    root.flush();
    assert.equal(root.value.open, true);

    root.rerender();
    assert.equal(root.value.open, true, "the same page keeps it open");

    path = "/features";
    root.rerender();
    assert.equal(root.value.open, false);

    path = "/about";
    root.rerender();
    assert.equal(root.value.open, false, "a route change with the menu shut does nothing");
  });
});
