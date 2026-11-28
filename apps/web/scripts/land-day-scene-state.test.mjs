/*
 * The busiest hour as a step scene (`components/land/sections/home/day-scene.tsx`, ui.md 5g.11 "Step
 * scenes", owner 28 Nov): the time rail is a real tablist and each frame of the scene is its step's
 * panel, so the selected step's frame is the one in front and the other two are inert (dimmed by
 * styles/land/home.css). The component is rendered by the real React server renderer with the real
 * library Tabs (the .tsx files are compiled with TypeScript's JSX transform on load); the rail's
 * rules (loops only while not chosen and not under reduced motion, holds on hover and focus) are
 * checked on the pure functions the component and the kit's in-view hook use.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import ts from "typescript";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");

registerHooks({
  resolve(specifier, ctx, next) {
    // The page's locale provider needs the whole site shell: the rail only needs its children.
    if (specifier.endsWith("/util/slider-locale"))
      return {
        url: "data:text/javascript,export const SliderLocale = ({ children }) => children;",
        shortCircuit: true,
      };
    return next(specifier, ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith("file:") || !url.endsWith(".tsx")) return next(url, ctx);
    const src = readFileSync(fileURLToPath(url), "utf8");
    const js = ts.transpileModule(src, {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        verbatimModuleSyntax: false,
      },
      fileName: fileURLToPath(url),
    }).outputText;
    return { format: "module", source: js, shortCircuit: true };
  },
});

const { createElement: h } = await import("react");
const { renderToString } = await import("react-dom/server");
const scene = await import(
  pathToFileURL(resolve(web, "components/land/sections/home/day-scene.tsx")).href
);
const inView = await import(pathToFileURL(resolve(web, "components/land/kit/in-view.ts")).href);
const { DayScene, DayStep, railLoops, nextStep, HOLD_MS } = scene;

const STEPS = [
  { key: "kiosk", time: "16:58", label: "Kiosk" },
  { key: "console", time: "17:02", label: "Register" },
  { key: "phone", time: "18:05", label: "Pickup" },
];

const html = renderToString(
  h(
    DayScene,
    { steps: STEPS, label: "The busiest hour, step by step" },
    h(
      "div",
      { className: "hd-scene", role: "group", "aria-label": "Scene" },
      h(DayStep, { id: "console", className: "hd-con" }, h("i", null, "console frame")),
      h(DayStep, { id: "kiosk", className: "hd-kiosk" }, h("i", null, "kiosk frame")),
      h(DayStep, { id: "phone", className: "hd-phone" }, h("i", null, "phone frame")),
    ),
  ),
);

/** The opening tag of the first element whose class list holds `cls`. */
function tagWith(cls) {
  const m = new RegExp(`<[a-z]+[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`).exec(html);
  assert.ok(m, `no element with class ${cls} in:\n${html}`);
  return m[0];
}
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const tabs = [...html.matchAll(/<[a-z]+[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);

describe("the busiest hour: a step scene", () => {
  it("draws the rail as a tablist with one tab per step, the first step selected", () => {
    assert.match(
      html,
      /role="tablist"[^>]*aria-label="The busiest hour, step by step"|aria-label="The busiest hour, step by step"[^>]*role="tablist"/,
    );
    assert.equal(tabs.length, 3);
    assert.deepEqual(
      tabs.map((t) => attr(t, "aria-selected")),
      ["true", "false", "false"],
    );
    // react-aria's tablist: roving tabindex (every tab is -1 in the server markup; once hydrated the
    // selected tab is the one tab stop), arrow keys, Home and End move the selection, mirrored in RTL
    assert.deepEqual(
      tabs.map((t) => attr(t, "tabindex")),
      ["-1", "-1", "-1"],
    );
    assert.match(html, /role="tablist" aria-orientation="horizontal"/);
    // the rail is first in reading order: tablist, then the panels
    assert.ok(html.indexOf('role="tablist"') < html.indexOf('role="tabpanel"'));
  });

  it("makes the selected step's frame its tabpanel, in front, and the other two inert", () => {
    const kiosk = tagWith("hd-kiosk");
    assert.equal(attr(kiosk, "role"), "tabpanel");
    assert.equal(attr(kiosk, "inert"), undefined);
    assert.equal(attr(kiosk, "data-inert"), undefined);
    // the selected tab names this panel, and the panel is labelled by the tab
    assert.equal(attr(tabs[0], "aria-controls"), attr(kiosk, "id"));
    assert.equal(attr(kiosk, "aria-labelledby"), attr(tabs[0], "id"));
    for (const cls of ["hd-con", "hd-phone"]) {
      const tag = tagWith(cls);
      assert.notEqual(attr(tag, "role"), "tabpanel", cls);
      assert.equal(attr(tag, "data-inert"), "true", cls);
      assert.ok(/\sinert(="[^"]*")?[\s>]/.test(tag), `${cls} is not inert: ${tag}`);
    }
    // every frame is drawn (the scene keeps its composition); the wrapper names the step in front
    assert.match(html, /console frame/);
    assert.match(html, /phone frame/);
    assert.equal(attr(tagWith("hd-live"), "data-step"), "kiosk");
  });

  it("shows no progress line before the scene is seen (nothing moves on mount or on the server)", () => {
    assert.doesNotMatch(html, /ld-tabprog/);
  });

  it("dims the frames that are not in front and raises the one that is (styles/land/home.css)", () => {
    const css = readFileSync(resolve(web, "styles/land/home.css"), "utf8");
    assert.match(
      css,
      /\.hd-step\[data-inert\],\s*\.hd-live:not\(\[data-step="phone"\]\) \.hd-lift \{\s*opacity: 0\.45;/,
    );
    assert.match(
      css,
      /\.hd-step:not\(\[data-inert\]\),\s*\.hd-live\[data-step="phone"\] \.hd-lift \{\s*z-index: 3;/,
    );
  });
});

describe("the rail's rules", () => {
  it("moves by itself only before the visitor chooses, never under reduced motion", () => {
    assert.equal(railLoops(true, false, 3, 0), true);
    assert.equal(railLoops(false, false, 3, 1), false, "a step was chosen");
    assert.equal(railLoops(true, true, 3, 0), false, "reduced motion: static, manual tabs only");
    assert.equal(railLoops(true, false, 3, -1), false, "not seen yet");
    assert.equal(railLoops(true, false, 1, 0), false, "one step has nowhere to go");
  });

  it("goes to the next step and back to the first after the last, every 5 to 7 s", () => {
    assert.deepEqual(
      [0, 1, 2].map((i) => nextStep(i, 3)),
      [1, 2, 0],
    );
    assert.ok(HOLD_MS >= 5000 && HOLD_MS <= 7000);
  });

  it("holds while the pointer or keyboard focus is on the scene, and under reduced motion", () => {
    const base = {
      inView: true,
      hidden: false,
      hovered: false,
      focused: false,
      reduced: false,
      hold: true,
    };
    assert.equal(inView.demoRunning(base), true);
    assert.equal(inView.demoRunning({ ...base, hovered: true }), false, "hover");
    assert.equal(inView.demoRunning({ ...base, focused: true }), false, "focus inside");
    assert.equal(inView.demoRunning({ ...base, reduced: true }), false, "reduced motion");
    assert.equal(inView.demoRunning({ ...base, hidden: true }), false, "hidden tab");
    assert.equal(inView.demoRunning({ ...base, inView: false }), false, "off screen");
  });
});
