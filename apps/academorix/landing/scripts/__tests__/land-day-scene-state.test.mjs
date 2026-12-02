/*
 * `src/components/land/sections/home/day-scene.tsx`: the first step is marked by adjusting state while
 * rendering (not by an effect), and the timer reads `active` instead of a functional update
 * (oxlint react/set-state-in-effect, react/exhaustive-effect-dependencies). The two state machines
 * are modelled here exactly as the component had them and as it has them now, driven by the same
 * events, and must show the same active step after every event. The source is read to prove the
 * component holds the new shape.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = readFileSync(
  resolve(web, "src", "components", "land", "sections", "home", "day-scene.tsx"),
  "utf8",
);

const N = 3;

/** Old: `seen` flips, then an effect (after the render) sets active to 0 when it is still -1. */
function oldMachine() {
  const m = { active: -1, seen: false };
  const effect = () => {
    if (m.seen && m.active < 0) m.active = 0;
  };
  return {
    state: () => m.active,
    setSeen: (v) => {
      m.seen = v;
      effect();
    },
    click: (i) => {
      m.active = i;
      effect();
    },
    tick: () => {
      m.active = (m.active + 1) % N;
      effect();
    },
  };
}
/** New: the same adjustment, made during the render. */
function newMachine() {
  const m = { active: -1, seen: false };
  const render = () => {
    if (m.seen && m.active < 0) m.active = 0;
  };
  return {
    state: () => m.active,
    setSeen: (v) => {
      m.seen = v;
      render();
    },
    click: (i) => {
      m.active = i;
      render();
    },
    tick: () => {
      // the timer is only armed while running (active >= 0), and it reads active
      m.active = (m.active + 1) % N;
      render();
    },
  };
}

test("the first step is marked once the scene is seen and stays marked when it leaves the screen", () => {
  const a = oldMachine();
  const b = newMachine();
  const script = [
    ["setSeen", false],
    ["setSeen", true],
    ["tick"],
    ["tick"],
    ["setSeen", false],
    ["tick"],
    ["click", 0],
    ["tick"],
    ["tick"],
    ["tick"],
    ["setSeen", true],
  ];
  for (const [fn, arg] of script) {
    a[fn](arg);
    b[fn](arg);
    assert.equal(b.state(), a.state(), `${fn} ${arg ?? ""}`);
  }
  const c = oldMachine();
  const d = newMachine();
  c.setSeen(false);
  d.setSeen(false);
  assert.equal(c.state(), -1);
  assert.equal(d.state(), -1);
});

test("day-scene.tsx holds the new shape: render-time adjustment, no effect for it, the progress line moves the rail", () => {
  // `seen` of the model is the in-view hook's `entered` flag in the component (`useDemoInView`, ACA-2385).
  assert.match(src, /\n {2}if \(entered && active < 0\) setActive\(0\);\n/);
  assert.doesNotMatch(src, /useEffect\(\(\) => \{\s*if \(entered && active < 0\)/);
  // The wait is a progress line in each step (5g.11): when it ends it moves the rail to the next step,
  // so the line and the move cannot drift apart; no timer of its own is left.
  assert.match(src, /onDone=\{\(\) => setActive\(\(active \+ 1\) % steps\.length\)\}/);
  assert.match(src, /tabProgressState\(i, active\)/);
  assert.doesNotMatch(src, /window\.setTimeout/);
  // Under reduced motion no line is drawn and the rail stays on the picked step (manual tabs).
  assert.match(src, /auto && !reduced && steps\.length > 1 && active >= 0/);
});
