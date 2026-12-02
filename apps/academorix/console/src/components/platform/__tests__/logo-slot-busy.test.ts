/*
 * ACA-2468: the logo slots on the onboarding branding step (and the branding settings) re-rendered
 * without end. Each slot's dropzone reports "busy?" from an effect that runs again whenever its
 * callback changes; the slots give it a new callback on every render, so the same report arrives
 * after every render, and each one stored a fresh copy of the busy state, which rendered again.
 *
 * The probe has both dropzones report in the render phase, after every render, as they do after
 * every commit; it runs under `react-dom/server` with no DOM. React gives up after 25 renders.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { createElement } from "react";
import { renderToString } from "react-dom/server";

import type { LogoSlot } from "@/functions/logo-slot.function";

import { useLogoSlotBusy } from "../logo-slot-busy.ts";

type Busy = Record<LogoSlot, boolean>;

/** Renders a probe whose dropzones are busy as `timeline` says, one entry per render. */
function run(timeline: readonly Busy[]) {
  const calls: boolean[] = [];
  let renders = 0;
  function Probe() {
    const now = timeline[Math.min(renders++, timeline.length - 1)]!;
    const setSlotBusy = useLogoSlotBusy((b) => calls.push(b));
    // Each dropzone's report: its busy state at this point, again after every render.
    setSlotBusy("light", now.light);
    setSlotBusy("dark", now.dark);
    return null;
  }
  renderToString(createElement(Probe));
  return { calls, renders };
}

test("idle dropzones reporting after every render settle at once (React #185)", () => {
  const r = run([{ light: false, dark: false }]);
  assert.equal(r.renders, 1);
  assert.deepEqual(r.calls, []);
});

test("a slot that starts uploading is told once; the same report again changes nothing", () => {
  const r = run([{ light: true, dark: false }]);
  assert.equal(r.renders, 2);
  assert.deepEqual(r.calls, [true]);
});

test("the group stays busy while either slot uploads, and says when both are done", () => {
  const r = run([
    { light: true, dark: false },
    { light: true, dark: true },
    { light: false, dark: true },
    { light: false, dark: false },
  ]);
  assert.equal(r.renders, 5);
  assert.deepEqual(r.calls, [true, true, true, false]);
});
