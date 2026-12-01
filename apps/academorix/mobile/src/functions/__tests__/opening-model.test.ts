import { ACADEMORIX_EVENTS } from "@academorix/analytics";
import { PICTOGRAMS } from "@academorix/brand/pictograms";
import { openingSchedule } from "@academorix/ui/opening";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OPENING_BEATS } from "../../constants/opening-beats.constant";
import {
  BEAT_LATE_MS,
  beatCrossed,
  createOpeningRun,
  decideOpening,
  impactsOf,
  isLinkOpenPath,
  markStyleAt,
  openingPlan,
  pictureAt,
  ringGlyphAt,
  scheduleOf,
  welcomeSeenProps,
  welcomeSkippedProps,
  type OpeningEnd,
  type OpeningPlan,
} from "../opening-model.function";

/* ACA-2835: the first-open opening on the phone (boards MobileFirstOpenTimelineP1 / P2, Beats, States). */

const close = (a: number, b: number, digits = 2) => expect(a).toBeCloseTo(b, digits);

describe("the beat table", () => {
  const t = OPENING_BEATS;

  it("cuts ten sports, in the boards' order, on quickening beats from 0 ms", () => {
    expect(t.cuts.map((c) => c.sport)).toEqual([
      "sport-football",
      "sport-swimming",
      "sport-basketball",
      "sport-martial-arts",
      "sport-tennis",
      "sport-gymnastics",
      "sport-athletics",
      "sport-volleyball",
      "sport-handball",
      "sport-padel",
    ]);
    expect(t.cuts[0]?.at).toBe(0);
    const gaps = t.cuts.slice(1).map((c, i) => c.at - (t.cuts[i]?.at ?? 0));
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThan(gaps[i - 1] ?? Infinity);
    for (const c of t.cuts) expect(PICTOGRAMS[c.sport].length).toBeGreaterThan(0);
  });

  it("is the CTO's final table: times and haptics", () => {
    expect(t.cuts.map((c) => c.at)).toEqual([0, 230, 449, 657, 853, 1039, 1213, 1377, 1529, 1670]);
    expect(t.cuts.map((c) => c.haptic)).toEqual([
      ...Array<string>(5).fill("light"),
      ...Array<string>(5).fill("rigid"),
    ]);
    expect(t.gather).toEqual({ at: 1800, haptic: "none" });
    expect(t.landing).toEqual({ at: 2420, haptic: "heavy" });
    expect(t.handoff).toEqual({ at: 4120, haptic: "none" });
    expect(t.stillMs).toBe(1500);
    expect({ box: t.box, ringRadius: t.ringRadius, ringSize: t.ringSize }).toEqual({
      box: 120,
      ringRadius: 128,
      ringSize: 32,
    });
  });

  it("is the desktop's clock, to the millisecond (one timeline for desktop, web and phone)", () => {
    const desktop = openingSchedule(t.cuts.length);
    const phone = scheduleOf(t);
    phone.cuts.forEach((at, i) =>
      expect(Math.abs(at - (desktop.cuts[i] ?? -1))).toBeLessThan(0.001),
    );
    close(phone.gather, desktop.gather, 3);
    close(phone.landing, desktop.landing, 3);
    close(phone.end, desktop.end, 3);
  });

  it("fires eleven impacts: five light, five rigid, one heavy as the mark lands", () => {
    const impacts = impactsOf(t);
    expect(impacts).toHaveLength(11);
    expect(impacts.filter((i) => i.haptic === "light")).toHaveLength(5);
    expect(impacts.filter((i) => i.haptic === "rigid")).toHaveLength(5);
    expect(impacts.filter((i) => i.haptic === "heavy")).toEqual([{ at: 2420, haptic: "heavy" }]);
    // Every impact is on a beat with a visible change (a cut or the landing), in time order.
    const visible = new Set([...t.cuts.map((c) => c.at), t.landing.at]);
    for (const i of impacts) expect(visible.has(i.at)).toBe(true);
    const times = impacts.map((i) => i.at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});

describe("the picture matches the board frames", () => {
  const s = scheduleOf(OPENING_BEATS);

  it("starts on the launch screen's mark, then shows one sport per beat, cut instantly", () => {
    expect(pictureAt(s, -1, false)).toEqual({ cut: -1, ring: -1, mark: 1 });
    expect(pictureAt(s, 0, false)).toEqual({ cut: 0, ring: -1, mark: 0 });
    expect(pictureAt(s, 229, false).cut).toBe(0);
    expect(pictureAt(s, 230, false).cut).toBe(1);
    expect(pictureAt(s, 1100, false).cut).toBe(5);
    expect(pictureAt(s, 1670, false).cut).toBe(9);
  });

  it("forms the ring at 1,800 ms, closes it by 2,100 and 2,200, lands the mark at 2,420", () => {
    const formed = pictureAt(s, 1800, false);
    expect(formed.cut).toBe(-1);
    expect(formed.ring).toBe(0);
    expect(ringGlyphAt(0, 10, formed.ring, 128)).toEqual({ x: 128, y: 0, scale: 1, opacity: 1 });
    const second = ringGlyphAt(1, 10, formed.ring, 128);
    close(second.x, 103.55);
    close(second.y, 75.24);

    const closing = ringGlyphAt(0, 10, pictureAt(s, 2100, false).ring, 128);
    close(closing.x, 70, 1);
    close(closing.scale, 0.728);
    close(closing.opacity, 0.547);

    const arriving = pictureAt(s, 2200, false);
    const glyph = ringGlyphAt(0, 10, arriving.ring, 128);
    close(glyph.x, 22.88, 1);
    close(glyph.scale, 0.507);
    close(glyph.opacity, 0.179);
    const mark = markStyleAt(arriving.mark);
    close(mark.opacity, 0.394);
    close(mark.scale, 0.758);

    expect(pictureAt(s, 2420, false)).toEqual({ cut: -1, ring: -1, mark: 1 });
    expect(pictureAt(s, 4000, false)).toEqual({ cut: -1, ring: -1, mark: 1 });
  });

  it("reduced motion: the final frame at every instant (the mark, still)", () => {
    for (const at of [-1, 0, 900, 2000, 1500]) {
      expect(pictureAt(s, at, true)).toEqual({ cut: -1, ring: -1, mark: 1 });
    }
  });

  it("hides the ring outside the gather", () => {
    expect(ringGlyphAt(3, 10, -1, 128).opacity).toBe(0);
  });
});

describe("whether it plays", () => {
  const base = { openingSeen: false, welcomeSeen: false, replaying: false, linked: false };

  it("plays once per install, never on a replay", () => {
    expect(decideOpening(base)).toBe("play");
    expect(decideOpening({ ...base, openingSeen: true })).toBe("none");
    expect(decideOpening({ ...base, replaying: true })).toBe("none");
  });

  it("never on an install that has left the welcome before (an update)", () => {
    expect(decideOpening({ ...base, welcomeSeen: true })).toBe("none");
    expect(decideOpening({ ...base, welcomeSeen: true, linked: true })).toBe("none");
  });

  it("deep link: never plays when a link opened the app or the welcome (recorded as skipped)", () => {
    expect(decideOpening({ ...base, linked: true })).toBe("skip-link");
    expect(decideOpening({ ...base, openingSeen: true, linked: true })).toBe("none");
  });

  it("counts a followed link, but not a bare launch or the dev client's launcher", () => {
    expect(isLinkOpenPath("/join/abc123")).toBe(true);
    expect(isLinkOpenPath("/magic-link?token=x")).toBe(true);
    expect(isLinkOpenPath("/welcome?workspace=kouta")).toBe(true);
    expect(isLinkOpenPath("/")).toBe(false);
    expect(isLinkOpenPath("")).toBe(false);
    expect(isLinkOpenPath("/expo-development-client/?url=http%3A%2F%2F10.0.0.2%3A8082")).toBe(
      false,
    );
  });
});

describe("the link memory", () => {
  beforeEach(() => vi.resetModules());

  it("deep link: remembers a link for this run and tells a playing opening", async () => {
    const m = await import("../opening-model.function");
    const heard = vi.fn();
    const off = m.subscribeLinkOpened(heard);
    expect(m.openedByLink()).toBe(false);
    m.noteIncomingLink("/");
    expect(m.openedByLink()).toBe(false);
    m.noteIncomingLink("/join/tok_1");
    expect(m.openedByLink()).toBe(true);
    m.noteIncomingLink("/join/tok_2");
    expect(heard).toHaveBeenCalledTimes(1);
    off();
  });
});

describe("how it plays", () => {
  const play = openingPlan(OPENING_BEATS, { reducedMotion: false, haptics: true });

  it("plays the motion with the eleven impacts, then hands over at 4,120 ms", () => {
    expect(play.still).toBe(false);
    expect(play.impacts).toEqual(impactsOf(OPENING_BEATS));
    expect(play.endsAt).toBe(4120);
  });

  it("reduced motion: the final frame for 1,500 ms, no haptics, then the welcome", () => {
    const still = openingPlan(OPENING_BEATS, { reducedMotion: true, haptics: true });
    expect(still).toEqual({ still: true, impacts: [], endsAt: 1500 });
  });

  it("haptics off: the same motion and times, silent", () => {
    const silent = openingPlan(OPENING_BEATS, { reducedMotion: false, haptics: false });
    expect(silent).toEqual({ still: false, impacts: [], endsAt: 4120 });
  });
});

describe("the frame clock's beats", () => {
  const times = impactsOf(OPENING_BEATS).map((i) => i.at);

  it("fires the beat at 0 on the first frame, and each beat on the frame that crosses it", () => {
    expect(beatCrossed(times, -1, 0)).toBe(0);
    expect(beatCrossed(times, 0, 16.7)).toBe(-1);
    expect(beatCrossed(times, 225, 241.7)).toBe(1);
    expect(beatCrossed(times, 2410, 2426.7)).toBe(10);
    expect(beatCrossed(times, 4100, 4116.7)).toBe(-1);
  });

  it("drops a stale beat (a long frame, a return from the background) and never fires a burst", () => {
    expect(beatCrossed(times, 200, 230 + BEAT_LATE_MS + 1)).toBe(-1);
    // Two beats crossed in one long frame: only the latest, and only if it is fresh.
    expect(beatCrossed(times, 220, 455)).toBe(2);
    expect(beatCrossed(times, 0, 3000)).toBe(-1);
  });
});

describe("the run", () => {
  const plan: OpeningPlan = openingPlan(OPENING_BEATS, { reducedMotion: false, haptics: true });

  function start(p: OpeningPlan = plan) {
    let clock = 1000;
    const impact = vi.fn();
    const done = vi.fn<(how: OpeningEnd, ms: number) => void>();
    const run = createOpeningRun({ plan: p, impact, onDone: done, now: () => clock });
    return { run, impact, done, at: (ms: number) => (clock = 1000 + ms) };
  }

  it("fires each crossed beat's haptic, then reports the end once", () => {
    const { run, impact, done, at } = start();
    run.beat(0);
    run.beat(10);
    expect(impact.mock.calls).toEqual([["light"], ["heavy"]]);
    at(4120);
    run.end();
    run.end();
    expect(done.mock.calls).toEqual([["end", 4120]]);
    run.beat(5);
    expect(impact).toHaveBeenCalledTimes(2);
  });

  it("tap to skip: ends at once, cancels every haptic still to come, reports once", () => {
    const { run, impact, done, at } = start();
    run.beat(0);
    at(853);
    run.skip();
    // A beat the UI thread had already sent on its way arrives after the skip: dropped.
    run.beat(5);
    run.end();
    expect(impact).toHaveBeenCalledTimes(1);
    expect(done.mock.calls).toEqual([["skip", 853]]);
  });

  it("backgrounding cancels pending haptics; the motion still hands over", () => {
    const { run, impact, done, at } = start();
    run.background();
    run.beat(3);
    at(4120);
    run.end();
    expect(impact).not.toHaveBeenCalled();
    expect(done.mock.calls).toEqual([["end", 4120]]);
  });

  it("haptics off: no impact on any beat", () => {
    const { run, impact } = start(
      openingPlan(OPENING_BEATS, { reducedMotion: false, haptics: false }),
    );
    for (let i = 0; i < 11; i++) run.beat(i);
    expect(impact).not.toHaveBeenCalled();
  });

  it("a link arriving mid-run ends it as a link skip; unmounting reports nothing", () => {
    const linked = start();
    linked.at(300);
    linked.run.link();
    expect(linked.done.mock.calls).toEqual([["link", 300]]);

    const gone = start();
    gone.run.stop();
    gone.run.end();
    gone.run.beat(0);
    expect(gone.done).not.toHaveBeenCalled();
    expect(gone.impact).not.toHaveBeenCalled();
  });
});

describe("analytics payloads", () => {
  it("are the catalogued welcome events with the mobile surface and no personal data", () => {
    expect(welcomeSeenProps(false, 4120.4)).toEqual({
      surface: "mobile",
      reduced_motion: false,
      ms: 4120,
    });
    expect(welcomeSkippedProps("skip", 812.6)).toEqual({
      surface: "mobile",
      method: "skip",
      ms: 813,
    });
    expect(welcomeSkippedProps("link", -3)).toEqual({ surface: "mobile", method: "link", ms: 0 });
    expect(Object.keys(ACADEMORIX_EVENTS.welcome_seen).sort()).toEqual(
      Object.keys(welcomeSeenProps(true, 1)).sort(),
    );
    expect(Object.keys(ACADEMORIX_EVENTS.welcome_skipped).sort()).toEqual(
      Object.keys(welcomeSkippedProps("skip", 1)).sort(),
    );
  });
});
