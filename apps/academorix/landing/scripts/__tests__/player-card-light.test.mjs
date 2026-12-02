/*
 * Behaviour pin for the Player Card's moving light (src/components/land/kit/player-card-client.tsx):
 * the light state, `paint`, the recursive animation `frame`, `kick` and the effect that starts and
 * settles the sway. The refs are written in effects and handlers, not while rendering, and `frame`
 * is a named function expression (oxlint react/refs, immutability, memo-dependencies). The text
 * from "The light" to the sway effect is cut out of the component and run on the small hook
 * runtime in scripts/functions/hook-harness.function.mjs with a fake page.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { beforeEach, describe, it } from "node:test";

import { mount, react } from "../functions/hook-harness.function.mjs";

const src = readFileSync(
  new URL("../../src/components/land/kit/player-card-client.tsx", import.meta.url),
  "utf8",
);
const start = src.indexOf("  // The light: where it is");
const end = src.indexOf("}, [sway, kick]);", start);
assert.ok(start > 0 && end > start, "the light was not found in the player card");
const js = stripTypeScriptTypes(
  `function useLight(sway, ref, REST) {\n${src.slice(start, end + "}, [sway, kick]);".length)}\nreturn { s, kick, paint };\n}`,
);
const useLight = new Function("useRef", "useCallback", "useEffect", `${js}\nreturn useLight;`)(
  react.useRef,
  react.useCallback,
  react.useEffect,
);

const REST = { x: 62, y: 36 };
let frames;
let el;
let doc;
beforeEach(() => {
  frames = [];
  el = { vars: {}, style: { setProperty: (k, v) => (el.vars[k] = v) } };
  doc = { hidden: false };
  globalThis.document = doc;
  globalThis.requestAnimationFrame = (fn) => frames.push(fn) + 100;
  globalThis.cancelAnimationFrame = () => {};
});
/** Run the next scheduled frame at time t. */
const runFrame = (t) => frames.shift()(t);

describe("the player card's light", () => {
  it("rests at its place with nothing scheduled while the card does not sway", () => {
    const ref = { current: el };
    const root = mount(() => useLight(false, ref, REST));
    assert.equal(frames.length, 1, "the settle effect asks for one frame");
    runFrame(0);
    assert.equal(frames.length, 0, "already at rest: the frame schedules no more");
    assert.deepEqual(el.vars, {}, "nothing moves, nothing is painted");
    assert.equal(root.value.s.current.sway, false);
  });

  it("sways on a stage: frames keep coming and the light is painted", () => {
    const ref = { current: el };
    const root = mount(() => useLight(true, ref, REST));
    assert.equal(root.value.s.current.sway, true, "frame reads the sway the effect set");
    for (let i = 0; i < 5; i++) {
      assert.equal(frames.length, 1);
      runFrame(1000 * i);
    }
    assert.equal(frames.length, 1, "a swaying card is never done");
    assert.ok("--mx" in el.vars && "--my" in el.vars && "--ang" in el.vars);
    assert.notEqual(root.value.s.current.x, REST.x, "the light has moved off its rest place");
  });

  it("settles back to rest when the sway stops, then stops asking for frames", () => {
    const ref = { current: el };
    let sway = true;
    const root = mount(() => useLight(sway, ref, REST));
    for (let i = 0; i < 5; i++) runFrame(1000 * i);

    sway = false;
    root.rerender();
    assert.equal(root.value.s.current.sway, false);
    assert.equal(root.value.s.current.tx, REST.x);
    assert.equal(root.value.s.current.ty, REST.y);
    for (let i = 0; i < 400 && frames.length; i++) runFrame(10_000 + i);
    assert.equal(frames.length, 0, "the light settled and the frames stopped");
    assert.ok(Math.abs(root.value.s.current.x - REST.x) <= 0.05 + 1e-9);
  });

  it("does not move while the tab is hidden, and kick does not stack frames", () => {
    const ref = { current: el };
    const root = mount(() => useLight(true, ref, REST));
    doc.hidden = true;
    runFrame(0);
    assert.equal(frames.length, 0, "a hidden tab ends the loop");
    assert.equal(root.value.s.current.raf, 0, "and leaves no stale frame id behind");

    doc.hidden = false;
    root.value.kick();
    root.value.kick();
    assert.equal(frames.length, 1, "a second kick while a frame is due adds nothing");
  });
});
