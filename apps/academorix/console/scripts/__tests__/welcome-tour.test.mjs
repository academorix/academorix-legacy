#!/usr/bin/env node
/* The console welcome tour: steps, resume and the "show once" rules (2026-11 shell review). */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  mayShowTour,
  readsSettled,
  tourProgress,
  tourStepKey,
  tourSteps,
  TOUR_DONE_KEY,
} from "../../src/components/onboarding/welcome-tour-model.ts";

const seen =
  (...ids) =>
  (id) =>
    ids.includes(id);
const ready = {
  dismissalsReady: true,
  summaryReady: true,
  runReady: true,
  journeyPending: false,
  onOnboardingRoute: false,
  wide: true,
  modalOpen: false,
  done: false,
};

test("the scope step exists only when the header has a scope switcher", () => {
  assert.deepEqual(tourSteps({ hasScopeSwitcher: true }), ["scope", "search", "help"]);
  assert.deepEqual(tourSteps({ hasScopeSwitcher: false }), ["search", "help"]);
});

test("a new member starts at the first step", () => {
  const steps = tourSteps({ hasScopeSwitcher: true });
  assert.deepEqual(tourProgress(steps, seen()), { done: false, index: 0 });
});

test("the tour resumes at the first step not seen", () => {
  const steps = tourSteps({ hasScopeSwitcher: true });
  assert.deepEqual(tourProgress(steps, seen(tourStepKey("scope"))), { done: false, index: 1 });
  assert.deepEqual(tourProgress(steps, seen(tourStepKey("scope"), tourStepKey("search"))), {
    done: false,
    index: 2,
  });
});

test("done or skipped is final, and so is having seen every step", () => {
  const steps = tourSteps({ hasScopeSwitcher: true });
  assert.equal(tourProgress(steps, seen(TOUR_DONE_KEY)).done, true);
  assert.equal(tourProgress(steps, seen(...steps.map(tourStepKey))).done, true);
});

test("it opens only when everything it depends on is ready and nothing else is on screen", () => {
  assert.equal(mayShowTour(ready), true);
  for (const blocker of [
    { dismissalsReady: false },
    { summaryReady: false },
    { journeyPending: true },
    { onOnboardingRoute: true },
    { wide: false },
    { modalOpen: true },
    { done: true },
  ])
    assert.equal(mayShowTour({ ...ready, ...blocker }), false, JSON.stringify(blocker));
});

test("the tour waits for the member's personal run (it never starts one)", () => {
  assert.equal(mayShowTour({ ...ready, runReady: false }), false);
  assert.equal(mayShowTour(ready), true);
});

test("the tour does not open before the platform tours read settles", () => {
  assert.equal(readsSettled({ summaryLoaded: true, platformPending: true }), false);
  assert.equal(readsSettled({ summaryLoaded: false, platformPending: false }), false);
  // An answer, or an error, settles the read: the platform tour or the app's own runs.
  assert.equal(readsSettled({ summaryLoaded: true, platformPending: false }), true);
  const waiting = {
    ...ready,
    summaryReady: readsSettled({ summaryLoaded: true, platformPending: true }),
  };
  assert.equal(mayShowTour(waiting), false);
});
