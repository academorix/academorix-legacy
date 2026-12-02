import { STAFF_STATUS_WORDS, type StaffStatusWord } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  autoStatus,
  clockState,
  CLOCK_OPEN_MAX_MS,
  decideClear,
  effectiveStatus,
  followedSession,
  isSessionWord,
  nextLocalMidnight,
  onLeaveOn,
  SESSION_LEAD_MS,
  SESSION_UNTIL_MAX_MS,
  TOURNAMENT_UNTIL_MAX_MS,
  type SessionWindow,
  type ShownStatus,
} from "../functions/rules-status";

/*
 * ACA-1837, the staff status rules: a status always clears itself (a session word at the end of the
 * session it follows, "off today" at the end of the academy's day, a tournament at the end given or
 * the end of the day), a word past its instant is never shown, and the automatic status is worked
 * out from approved leave, the sessions the person coaches and their clock-in, nothing else.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DUBAI = "Asia/Dubai"; // UTC+4 all year
const NOW = new Date("2026-12-01T13:00:00Z"); // 17:00 in Dubai

const at = (minutesFromNow: number) => new Date(NOW.getTime() + minutesFromNow * MIN);
const session = (startMin: number, endMin: number, kind = "training"): SessionWindow => ({
  startsAt: at(startMin),
  endsAt: at(endMin),
  kind,
});

describe("the closed list of words", () => {
  it("is the four words and only session words follow a session", () => {
    expect([...STAFF_STATUS_WORDS]).toEqual([
      "on_the_pitch",
      "in_a_session",
      "off_today",
      "at_a_tournament",
    ]);
    expect(STAFF_STATUS_WORDS.filter(isSessionWord)).toEqual(["on_the_pitch", "in_a_session"]);
  });
});

describe("followedSession", () => {
  it("follows the session running now", () => {
    const s = session(-30, 30);
    expect(followedSession([s], NOW)).toBe(s);
  });

  it("with two running, follows the one that ends last", () => {
    const short = session(-30, 10);
    const long = session(-10, 50);
    expect(followedSession([short, long], NOW)).toBe(long);
  });

  it("follows one that starts within the lead hour, the earliest first", () => {
    const soon = session(20, 80);
    const later = session(50, 110);
    expect(followedSession([later, soon], NOW)).toBe(soon);
    expect(followedSession([session(SESSION_LEAD_MS / MIN, 120)], NOW)).not.toBeNull();
  });

  it("ignores a session that starts later than the lead, one that ended, and one ending right now", () => {
    expect(followedSession([session(SESSION_LEAD_MS / MIN + 1, 200)], NOW)).toBeNull();
    expect(followedSession([session(-120, -5)], NOW)).toBeNull();
    expect(followedSession([session(-60, 0)], NOW)).toBeNull();
    expect(followedSession([], NOW)).toBeNull();
  });

  it("a running session wins over one about to start", () => {
    const running = session(-5, 25);
    expect(followedSession([session(10, 70), running], NOW)).toBe(running);
  });
});

describe("nextLocalMidnight", () => {
  it("is the end of the academy's local day, not of the UTC day", () => {
    // 17:00 Dubai on 1 Dec: the day ends at 00:00 on 2 Dec Dubai = 20:00 UTC on 1 Dec.
    expect(nextLocalMidnight(NOW, DUBAI).toISOString()).toBe("2026-12-01T20:00:00.000Z");
    // 21:00 UTC is already 2 Dec in Dubai: the day ends at 00:00 on 3 Dec Dubai.
    expect(nextLocalMidnight(new Date("2026-12-01T21:00:00Z"), DUBAI).toISOString()).toBe(
      "2026-12-02T20:00:00.000Z",
    );
  });

  it("follows a daylight saving change inside the day", () => {
    // New York springs forward on 8 Mar 2026: that day has 23 hours, so local midnight after
    // 12:00 UTC on the 8th (08:00 EDT) is 04:00 UTC on the 9th.
    expect(
      nextLocalMidnight(new Date("2026-03-08T12:00:00Z"), "America/New_York").toISOString(),
    ).toBe("2026-03-09T04:00:00.000Z");
  });
});

describe("decideClear", () => {
  const ask = (
    word: (typeof STAFF_STATUS_WORDS)[number],
    over: { until?: Date | null; sessions?: SessionWindow[] } = {},
  ) =>
    decideClear({
      word,
      now: NOW,
      until: over.until ?? null,
      sessions: over.sessions ?? [],
      timeZone: DUBAI,
    });

  it("a session word clears when the session it follows ends", () => {
    const r = ask("in_a_session", { sessions: [session(-20, 40)] });
    expect(r).toEqual({ ok: true, clearsAt: at(40) });
    expect(ask("on_the_pitch", { sessions: [session(-20, 40)] })).toEqual({
      ok: true,
      clearsAt: at(40),
    });
  });

  it("a session word with no session near it needs an end", () => {
    expect(ask("on_the_pitch")).toEqual({ ok: false, why: "needs_end" });
    expect(ask("in_a_session", { sessions: [session(120, 180)] })).toEqual({
      ok: false,
      why: "needs_end",
    });
  });

  it("a session word takes the end the person gave, after now and within 12 hours", () => {
    expect(ask("on_the_pitch", { until: at(90) })).toEqual({ ok: true, clearsAt: at(90) });
    expect(ask("on_the_pitch", { until: at(0) })).toEqual({ ok: false, why: "end_invalid" });
    expect(ask("on_the_pitch", { until: at(-5) })).toEqual({ ok: false, why: "end_invalid" });
    expect(ask("on_the_pitch", { until: at(SESSION_UNTIL_MAX_MS / MIN + 1) })).toEqual({
      ok: false,
      why: "end_invalid",
    });
    expect(ask("on_the_pitch", { until: at(SESSION_UNTIL_MAX_MS / MIN) })).toMatchObject({
      ok: true,
    });
  });

  it("off today ends with the day and takes no end of its own", () => {
    expect(ask("off_today")).toEqual({ ok: true, clearsAt: new Date("2026-12-01T20:00:00Z") });
    expect(ask("off_today", { until: at(60) })).toEqual({ ok: false, why: "ends_by_itself" });
  });

  it("a tournament takes an end up to a week away, else ends with the day", () => {
    expect(ask("at_a_tournament")).toEqual({
      ok: true,
      clearsAt: new Date("2026-12-01T20:00:00Z"),
    });
    expect(ask("at_a_tournament", { until: at(3 * 24 * 60) })).toEqual({
      ok: true,
      clearsAt: at(3 * 24 * 60),
    });
    expect(ask("at_a_tournament", { until: at(TOURNAMENT_UNTIL_MAX_MS / MIN + 1) })).toEqual({
      ok: false,
      why: "end_invalid",
    });
    expect(ask("at_a_tournament", { until: at(-1) })).toEqual({ ok: false, why: "end_invalid" });
  });

  it("every word ends in the future", () => {
    const ends = STAFF_STATUS_WORDS.map((word) => {
      const r = ask(word, { sessions: [session(-10, 20)] });
      return r.ok ? r.clearsAt.getTime() : null;
    });
    expect(ends).toHaveLength(STAFF_STATUS_WORDS.length);
    for (const end of ends) expect(end).toBeGreaterThan(NOW.getTime());
  });
});

describe("clockState", () => {
  const ev = (kind: string, minutesAgo: number, atVenue: boolean | null) => ({
    kind,
    at: at(-minutesAgo),
    atVenue,
  });

  it("is out with no event or after a clock-out", () => {
    expect(clockState(null, NOW)).toBe("out");
    expect(clockState(ev("out", 5, true), NOW)).toBe("out");
  });

  it("is at the venue after a clock-in whose place check said yes, else in", () => {
    expect(clockState(ev("in", 5, true), NOW)).toBe("at_venue");
    expect(clockState(ev("in", 5, false), NOW)).toBe("in");
    expect(clockState(ev("in", 5, null), NOW)).toBe("in");
  });

  it("a clock-in nobody closed does not last for ever", () => {
    expect(clockState(ev("in", CLOCK_OPEN_MAX_MS / MIN - 1, true), NOW)).toBe("at_venue");
    expect(clockState(ev("in", CLOCK_OPEN_MAX_MS / MIN + 1, true), NOW)).toBe("out");
  });
});

describe("onLeaveOn", () => {
  it("covers both ends of the leave", () => {
    const leave = { fromDate: "2026-12-01", toDate: "2026-12-03" };
    expect(onLeaveOn(leave, "2026-11-30")).toBe(false);
    expect(onLeaveOn(leave, "2026-12-01")).toBe(true);
    expect(onLeaveOn(leave, "2026-12-03")).toBe(true);
    expect(onLeaveOn(leave, "2026-12-04")).toBe(false);
  });
});

describe("autoStatus", () => {
  const auto = (over: {
    sessions?: SessionWindow[];
    clock?: "at_venue" | "in" | "out";
    onLeaveToday?: boolean;
  }) =>
    autoStatus({
      now: NOW,
      timeZone: DUBAI,
      sessions: over.sessions ?? [],
      clock: over.clock ?? "out",
      onLeaveToday: over.onLeaveToday ?? false,
    });

  it("shows nothing with no leave and no running session", () => {
    expect(auto({})).toBeNull();
    expect(auto({ clock: "at_venue" })).toBeNull();
    expect(auto({ sessions: [session(-90, -10)] })).toBeNull();
    expect(auto({ sessions: [session(10, 70)] })).toBeNull();
  });

  it("approved leave today is off today until the day ends, whatever else is on", () => {
    expect(auto({ onLeaveToday: true, sessions: [session(-10, 50)], clock: "at_venue" })).toEqual({
      word: "off_today",
      source: "schedule",
      clearsAt: new Date("2026-12-01T20:00:00Z"),
    });
  });

  it("a running session is in a session until it ends", () => {
    expect(auto({ sessions: [session(-10, 50)] })).toEqual({
      word: "in_a_session",
      source: "schedule",
      clearsAt: at(50),
    });
    expect(auto({ sessions: [session(-10, 50)], clock: "in" })).toMatchObject({
      word: "in_a_session",
    });
  });

  it("the clock-in at the venue turns a training or a match into on the pitch", () => {
    for (const kind of ["training", "match"])
      expect(auto({ sessions: [session(-10, 50, kind)], clock: "at_venue" })).toEqual({
        word: "on_the_pitch",
        source: "clock",
        clearsAt: at(50),
      });
  });

  it("a private session or a trial stays in a session even when clocked in at the venue", () => {
    for (const kind of ["private_session", "trial"])
      expect(auto({ sessions: [session(-10, 50, kind)], clock: "at_venue" })).toMatchObject({
        word: "in_a_session",
        source: "schedule",
      });
  });

  it("with two running sessions it clears when the later one ends", () => {
    expect(auto({ sessions: [session(-30, 10), session(-5, 70)] })).toMatchObject({
      clearsAt: at(70),
    });
  });

  it("never names anything but a word, a source and an instant", () => {
    const r = auto({ sessions: [session(-10, 50)], clock: "at_venue" });
    expect(Object.keys(r ?? {}).sort()).toEqual(["clearsAt", "source", "word"]);
  });
});

describe("effectiveStatus", () => {
  const manual: { word: StaffStatusWord; clearsAt: Date } = {
    word: "at_a_tournament",
    clearsAt: at(120),
  };
  const auto: ShownStatus = { word: "in_a_session", source: "schedule", clearsAt: at(30) };

  it("a live word the person set wins over the automatic one", () => {
    expect(effectiveStatus({ manual, auto, now: NOW })).toEqual({
      word: "at_a_tournament",
      source: "manual",
      clearsAt: at(120),
    });
  });

  it("a word that cleared itself is gone: the automatic one shows, or nothing", () => {
    const late = new Date(NOW.getTime() + 121 * MIN);
    expect(effectiveStatus({ manual, auto: null, now: late })).toBeNull();
    expect(effectiveStatus({ manual, auto: { ...auto, clearsAt: at(200) }, now: late })).toEqual({
      ...auto,
      clearsAt: at(200),
    });
  });

  it("the very instant a word clears it is already gone", () => {
    expect(effectiveStatus({ manual, auto: null, now: manual.clearsAt })).toBeNull();
  });

  it("an automatic word past its instant is not shown", () => {
    expect(effectiveStatus({ manual: null, auto, now: at(31) })).toBeNull();
    expect(effectiveStatus({ manual: null, auto, now: NOW })).toEqual(auto);
  });

  it("nothing set and nothing worked out shows nothing", () => {
    expect(effectiveStatus({ manual: null, auto: null, now: NOW })).toBeNull();
  });
});

describe("the hour constant", () => {
  it("the lead is an hour", () => {
    expect(SESSION_LEAD_MS).toBe(HOUR);
  });
});
