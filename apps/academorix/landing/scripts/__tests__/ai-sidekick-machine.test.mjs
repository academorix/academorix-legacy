/**
 * The play order of the Academorix AI sidekick section on the home page (ACA-2386): the pure
 * reducer in `src/components/land/sections/home/ai-sidekick/machine.ts`. Held here: nothing starts
 * before the section is in view; the intro wakes, holds, then Owner, Coach, Family, Vision and back
 * to Owner; a late "done" from an earlier round is ignored; Skip only while a demo plays; Replay and
 * a pick start a new round; coming back into view restarts the role on screen; under reduced motion
 * the tip shows at once and nothing advances on its own while picks and Replay still work.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const M = await import("../../src/components/land/sections/home/ai-sidekick/machine.ts");
const {
  ADVANCE_MS,
  INITIAL_SIDEKICK,
  INTRO_HOLD_MS,
  WAKE_MS,
  canReplay,
  canSkip,
  demoPlaying,
  nextRole,
  sidekickReducer: step,
  timerFor,
  tipShown,
} = M;

const run = (events, from = INITIAL_SIDEKICK) => events.reduce(step, from);
/** Finish the role on screen: its demo reports done, then the hold ends. */
const finish = (s) =>
  step(step(s, { type: "done", role: s.view, round: s.rounds[s.view] }), { type: "advance" });
const ENV = { inView: true, hidden: false, held: false, reduced: false };

describe("ai sidekick machine: the play order", () => {
  it("waits for the section to come into view", () => {
    assert.equal(INITIAL_SIDEKICK.view, "intro");
    assert.equal(INITIAL_SIDEKICK.phase, "idle");
    assert.equal(timerFor(INITIAL_SIDEKICK, false), null);
    assert.equal(tipShown(INITIAL_SIDEKICK, false), false);
    // nothing but an entry moves it on
    for (const e of [
      { type: "woke" },
      { type: "introDone" },
      { type: "advance" },
      { type: "skip" },
    ])
      assert.equal(step(INITIAL_SIDEKICK, e), INITIAL_SIDEKICK, e.type);
  });

  it("wakes the mark, shows the tip, holds, then starts Owner", () => {
    let s = step(INITIAL_SIDEKICK, { type: "enter", reduced: false });
    assert.equal(s.phase, "wake");
    assert.equal(s.introRound, 1);
    assert.deepEqual(timerFor(s, false), { event: "woke", ms: WAKE_MS, clock: "play" });
    s = step(s, { type: "woke" });
    assert.equal(s.phase, "tip");
    assert.ok(tipShown(s, false));
    assert.deepEqual(timerFor(s, false), {
      event: "introDone",
      ms: INTRO_HOLD_MS,
      clock: "advance",
    });
    s = step(s, { type: "introDone" });
    assert.equal(s.view, "owner");
    assert.equal(s.phase, "play");
    assert.equal(s.rounds.owner, 1);
    assert.equal(s.chosen, false);
  });

  it("plays Owner, Coach, Family, Vision and goes back to Owner", () => {
    let s = run([{ type: "enter", reduced: false }, { type: "woke" }, { type: "introDone" }]);
    const seen = [s.view];
    for (let i = 0; i < 4; i++) {
      s = finish(s);
      seen.push(s.view);
    }
    assert.deepEqual(seen, ["owner", "coach", "family", "vision", "owner"]);
    assert.equal(s.rounds.owner, 2, "Owner starts a fresh round the second time");
    assert.equal(nextRole("vision"), "owner");
  });

  it("holds a finished answer with the tab's progress before the next role", () => {
    let s = run([{ type: "enter", reduced: false }, { type: "woke" }, { type: "introDone" }]);
    s = step(s, { type: "done", role: "owner", round: 1 });
    assert.equal(s.phase, "hold");
    assert.deepEqual(timerFor(s, false), { event: "advance", ms: ADVANCE_MS, clock: "advance" });
    assert.equal(canSkip(s, false), false, "nothing left to skip");
    assert.equal(demoPlaying(s, "owner", ENV), false, "a finished demo holds its frame");
  });

  it("ignores a late done from an earlier round or another role", () => {
    let s = run([{ type: "enter", reduced: false }, { type: "woke" }, { type: "introDone" }]);
    s = step(s, { type: "replay" });
    assert.equal(s.rounds.owner, 2);
    assert.equal(step(s, { type: "done", role: "owner", round: 1 }), s, "earlier round");
    assert.equal(step(s, { type: "done", role: "coach", round: 0 }), s, "another role");
    assert.equal(step(s, { type: "advance" }), s, "no hold to end while playing");
  });
});

describe("ai sidekick machine: Skip, Replay and picks", () => {
  const owner = () =>
    run([{ type: "enter", reduced: false }, { type: "woke" }, { type: "introDone" }]);

  it("Skip asks the playing demo for its finished answer, once", () => {
    let s = owner();
    assert.ok(canSkip(s, false));
    s = step(s, { type: "skip" });
    assert.equal(s.skip, true);
    assert.equal(canSkip(s, false), false);
    assert.equal(step(s, { type: "skip" }), s);
    // the demo then reports done as usual
    s = step(s, { type: "done", role: "owner", round: 1 });
    assert.equal(s.phase, "hold");
  });

  it("Skip and Replay do nothing on the intro", () => {
    const s = run([{ type: "enter", reduced: false }, { type: "woke" }]);
    assert.equal(canSkip(s, false), false);
    assert.equal(canReplay(s), false);
    assert.equal(step(s, { type: "skip" }), s);
    assert.equal(step(s, { type: "replay" }), s);
  });

  it("Replay starts the role on screen again, as the person's choice, without skip", () => {
    let s = step(owner(), { type: "skip" });
    s = step(s, { type: "done", role: "owner", round: 1 });
    s = step(s, { type: "replay" });
    assert.equal(s.view, "owner");
    assert.equal(s.phase, "play");
    assert.equal(s.rounds.owner, 2);
    assert.equal(s.skip, false);
    assert.equal(s.chosen, true);
  });

  it("a role card or tab starts that role; the tab already showing does nothing", () => {
    let s = run([{ type: "enter", reduced: false }, { type: "woke" }]);
    s = step(s, { type: "pick", role: "family" });
    assert.equal(s.view, "family");
    assert.equal(s.rounds.family, 1);
    assert.equal(s.chosen, true);
    assert.equal(step(s, { type: "pick", role: "family" }), s);
    // the order carries on from the chosen role
    s = finish(s);
    assert.equal(s.view, "vision");
    assert.equal(s.chosen, false, "an automatic move is not the person's choice");
  });

  it("a chosen role plays while the section is held; an automatic one waits", () => {
    const held = { ...ENV, held: true };
    const auto = owner();
    assert.equal(demoPlaying(auto, "owner", ENV), true);
    assert.equal(demoPlaying(auto, "owner", held), false);
    const chosen = step(auto, { type: "pick", role: "coach" });
    assert.equal(demoPlaying(chosen, "coach", held), true);
    assert.equal(demoPlaying(chosen, "owner", ENV), false, "only the role on screen plays");
    assert.equal(demoPlaying(chosen, "coach", { ...ENV, inView: false }), false, "off screen");
    assert.equal(demoPlaying(chosen, "coach", { ...ENV, hidden: true }), false, "hidden tab");
  });
});

describe("ai sidekick machine: leaving and coming back", () => {
  it("coming back restarts the role on screen with a new round", () => {
    let s = run([
      { type: "enter", reduced: false },
      { type: "woke" },
      { type: "introDone" },
      { type: "done", role: "owner", round: 1 },
      { type: "advance" },
      { type: "skip" },
    ]);
    assert.equal(s.view, "coach");
    s = step(s, { type: "enter", reduced: false });
    assert.equal(s.view, "coach");
    assert.equal(s.phase, "play");
    assert.equal(s.rounds.coach, 2);
    assert.equal(s.skip, false);
  });

  it("coming back to the intro wakes the mark again", () => {
    let s = run([{ type: "enter", reduced: false }, { type: "woke" }]);
    s = step(s, { type: "enter", reduced: false });
    assert.equal(s.phase, "wake");
    assert.equal(s.introRound, 2);
  });
});

describe("ai sidekick machine: reduced motion", () => {
  it("shows the tip at once and never advances on its own", () => {
    assert.equal(tipShown(INITIAL_SIDEKICK, true), true, "the server render shows the tip");
    let s = step(INITIAL_SIDEKICK, { type: "enter", reduced: true });
    assert.equal(s.phase, "tip");
    assert.equal(timerFor(s, true), null);
    s = step(s, { type: "pick", role: "coach" });
    assert.equal(s.view, "coach");
    s = step(s, { type: "done", role: "coach", round: 1 });
    assert.equal(s.phase, "hold");
    assert.equal(timerFor(s, true), null, "the hold never ends by itself");
    assert.equal(canSkip(s, true), false);
    assert.equal(demoPlaying(s, "coach", { ...ENV, reduced: true }), false);
  });

  it("tabs, picks and Replay still work", () => {
    let s = run([
      { type: "enter", reduced: true },
      { type: "pick", role: "vision" },
    ]);
    s = step(s, { type: "replay" });
    assert.equal(s.rounds.vision, 2);
    s = step(s, { type: "pick", role: "owner" });
    assert.equal(s.view, "owner");
    assert.equal(canSkip(s, true), false, "the finished answer is already shown");
  });

  it("coming back into view keeps the finished answer as it is", () => {
    const s = run([
      { type: "enter", reduced: true },
      { type: "pick", role: "family" },
    ]);
    assert.equal(step(s, { type: "enter", reduced: true }), s);
  });

  it("a wake left half-way when motion is reduced ends at once", () => {
    const s = step(INITIAL_SIDEKICK, { type: "enter", reduced: false });
    assert.deepEqual(timerFor(s, true), { event: "woke", ms: 0, clock: "play" });
  });
});
