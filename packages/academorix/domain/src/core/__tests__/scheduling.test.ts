import { describe, expect, it } from "vitest";

import type { Id } from "../ids";
import {
  FEED_TOKEN_PARAM,
  legacyFeedUrl,
  exceptionProblems,
  applySeriesEdit,
  breakOn,
  addToCalendarLinks,
  buildIcs,
  buildRRule,
  busyOverlapping,
  channelNeedsRenewal,
  describeRecurrence,
  detectAllConflicts,
  detectConflicts,
  endSeriesBefore,
  expandSeries,
  feedEvents,
  feedUrl,
  firstKeyFrom,
  firstNameOnly,
  foldLine,
  freeWindows,
  googleSubscribeUrl,
  icsDateTime,
  icsEscape,
  isLocalDateTime,
  isOccurrenceKey,
  localDateOf,
  maskAccount,
  mergeBusy,
  occurrencesInBreaks,
  previewMove,
  ratioCheck,
  resourcesOverlap,
  shortRecurrenceLabel,
  simpleRatioGuard,
  toFreeBusy,
  utcToLocal,
  validateBreak,
  validateRecurrence,
  validateSeries,
  webcalUrl,
  zoneOffsetMinutes,
  zonedWallToUtc,
  DEFAULT_RSVP_SETTINGS,
  type CalendarBreak,
  type ConflictContext,
  type FreeBusyBlock,
  type ScheduleSlot,
  type SchedulingResource,
  type SessionSeries,
} from "../scheduling/index";

// --- helpers -------------------------------------------------------------------------

const series = (over: Partial<SessionSeries> = {}): SessionSeries => ({
  id: "ser_u10" as Id<"series">,
  teamId: "tea_u10" as Id<"team">,
  kind: "training",
  title: "U10 training",
  timeZone: "Asia/Dubai",
  startLocal: "2026-09-07T17:00",
  durationMinutes: 90,
  rrule: "FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261220T235900Z",
  resourceIds: ["res_pitch1" as Id<"resource">],
  coachStaffIds: ["stf_omar" as Id<"staff">],
  skipBreaks: true,
  exceptions: {},
  rsvp: DEFAULT_RSVP_SETTINGS,
  version: 1,
  ...over,
});

const res = (
  over: Partial<SchedulingResource> & Pick<SchedulingResource, "id" | "name">,
): SchedulingResource => ({
  kind: "pitch",
  branchScopeId: "scp_downtown" as Id<"scope">,
  parentId: null,
  capacity: null,
  shared: false,
  staffId: null,
  sportKeys: ["football"],
  order: 0,
  ...over,
});

const PARK = res({ id: "res_park" as Id<"resource">, name: "Downtown Sports Park", kind: "venue" });
const PITCH1 = res({
  id: "res_pitch1" as Id<"resource">,
  name: "Pitch 1",
  parentId: PARK.id,
  capacity: 24,
});
const PITCH1A = res({
  id: "res_pitch1a" as Id<"resource">,
  name: "Pitch 1 · half A",
  parentId: PITCH1.id,
  capacity: 12,
});
const PITCH2 = res({
  id: "res_pitch2" as Id<"resource">,
  name: "Pitch 2",
  parentId: PARK.id,
  capacity: 24,
});
const POOL = res({
  id: "res_pool" as Id<"resource">,
  name: "25m Pool",
  kind: "pool",
  shared: true,
  capacity: 20,
  sportKeys: ["swimming"],
});
const RESOURCES = [PARK, PITCH1, PITCH1A, PITCH2, POOL];

const slot = (over: Partial<ScheduleSlot> & Pick<ScheduleSlot, "id">): ScheduleSlot => ({
  title: "U10 training",
  teamId: "tea_u10" as Id<"team">,
  start: "2026-10-12T13:00:00.000Z",
  end: "2026-10-12T14:30:00.000Z",
  resourceIds: [PITCH1.id],
  coachStaffIds: ["stf_omar" as Id<"staff">],
  status: "scheduled",
  ...over,
});

const athletes = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => `ath_${prefix}${i}` as Id<"athlete">);

const ctx = (over: Partial<ConflictContext> = {}): ConflictContext => ({
  slots: [],
  resources: RESOURCES,
  rosters: {
    tea_u10: athletes("u10_", 13),
    tea_u12g: athletes("u12_", 12),
    tea_swim: athletes("sw_", 8),
    tea_swim2: athletes("sw2_", 14),
  },
  staffNames: { stf_omar: "Coach Omar", stf_lina: "Coach Lina" },
  timeZone: "Asia/Dubai",
  ...over,
});

// --- time zones ------------------------------------------------------------------------

describe("time zones", () => {
  it("converts fixed-offset zones", () => {
    expect(zonedWallToUtc("2026-10-12T17:00", "Asia/Dubai").toISOString()).toBe(
      "2026-10-12T13:00:00.000Z",
    );
    expect(utcToLocal("2026-10-12T13:00:00.000Z", "Asia/Dubai")).toBe("2026-10-12T17:00");
    expect(zoneOffsetMinutes(new Date("2026-06-01T00:00:00Z"), "Asia/Dubai")).toBe(240);
  });

  it("follows New York's offset across DST", () => {
    expect(zoneOffsetMinutes(new Date("2026-01-15T12:00:00Z"), "America/New_York")).toBe(-300);
    expect(zoneOffsetMinutes(new Date("2026-07-15T12:00:00Z"), "America/New_York")).toBe(-240);
  });

  it("pushes a wall time inside the spring-forward gap forward (compatible)", () => {
    // 2026-03-08 02:30 doesn't exist in New York; it resolves to 03:30 EDT.
    const d = zonedWallToUtc("2026-03-08T02:30", "America/New_York");
    expect(d.toISOString()).toBe("2026-03-08T07:30:00.000Z");
    expect(utcToLocal(d, "America/New_York")).toBe("2026-03-08T03:30");
  });

  it("resolves a fall-back overlap to the earlier instant", () => {
    // 2026-11-01 01:30 happens twice in New York (EDT then EST).
    expect(zonedWallToUtc("2026-11-01T01:30", "America/New_York").toISOString()).toBe(
      "2026-11-01T05:30:00.000Z",
    );
    // London: 2026-10-25 01:30 happens in BST first.
    expect(zonedWallToUtc("2026-10-25T01:30", "Europe/London").toISOString()).toBe(
      "2026-10-25T00:30:00.000Z",
    );
  });

  it("handles the southern hemisphere (Sydney DST ends in April)", () => {
    expect(zonedWallToUtc("2026-04-04T17:00", "Australia/Sydney").toISOString()).toBe(
      "2026-04-04T06:00:00.000Z",
    );
    expect(zonedWallToUtc("2026-04-06T17:00", "Australia/Sydney").toISOString()).toBe(
      "2026-04-06T07:00:00.000Z",
    );
  });

  it("gives the academy-local date, not the UTC one", () => {
    // 22:30 UTC on the 11th is 02:30 on the 12th in Dubai.
    expect(localDateOf("2026-10-11T22:30:00Z", "Asia/Dubai")).toBe("2026-10-12");
  });

  it("validates local date-times", () => {
    expect(isLocalDateTime("2026-02-29T10:00")).toBe(false);
    expect(isLocalDateTime("2026-02-28T24:00")).toBe(false);
    expect(isLocalDateTime("2028-02-29T10:00")).toBe(true);
  });
});

// --- recurrence ------------------------------------------------------------------------

describe("recurrence rules", () => {
  it("builds and validates RRULEs", () => {
    const r = buildRRule({
      frequency: "weekly",
      interval: 1,
      weekdays: ["MO", "WE"],
      until: "2026-12-20",
      count: null,
    });
    expect(r).toBe("FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261220T235900Z");
    expect(validateRecurrence(r)).toBeNull();
    expect(
      buildRRule({ frequency: "weekly", interval: 2, weekdays: ["SA"], until: null, count: 6 }),
    ).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=SA;COUNT=6");
    expect(validateRecurrence("FREQ=HOURLY")).toMatch(/daily, weekly or monthly/);
    expect(validateRecurrence("FREQ=WEEKLY", { requireEnd: true })).toMatch(/end date/);
    expect(validateRecurrence("FREQ=WEEKLY;COUNT=999")).toMatch(/1 to 260/);
    expect(validateRecurrence("nonsense")).not.toBeNull();
  });

  it("describes rules for people", () => {
    expect(describeRecurrence("FREQ=WEEKLY;BYDAY=MO,WE")).toBe("Every week on Monday, Wednesday");
    expect(shortRecurrenceLabel("FREQ=WEEKLY;BYDAY=WE,MO")).toBe("Weekly · Mon, Wed");
    expect(shortRecurrenceLabel("FREQ=WEEKLY;INTERVAL=2;BYDAY=SA")).toBe("Every 2 weeks · Sat");
    expect(shortRecurrenceLabel("FREQ=DAILY")).toBe("Daily");
    expect(describeRecurrence(null)).toBeNull();
  });

  it("validates series drafts", () => {
    expect(validateSeries(series())).toBeNull();
    expect(validateSeries(series({ title: " " }))).toMatch(/title/);
    expect(validateSeries(series({ durationMinutes: 2 }))).toMatch(/5 minutes/);
    expect(validateSeries(series({ startLocal: "2026-09-07 17:00" }))).toMatch(/start/);
  });
});

describe("expandSeries", () => {
  const window = { from: "2026-09-01T00:00:00Z", to: "2026-10-01T00:00:00Z" };

  it("expands in local time and converts to UTC", () => {
    const occ = expandSeries(series(), window);
    expect(occ.map((o) => o.startLocal)).toEqual([
      "2026-09-07T17:00",
      "2026-09-09T17:00",
      "2026-09-14T17:00",
      "2026-09-16T17:00",
      "2026-09-21T17:00",
      "2026-09-23T17:00",
      "2026-09-28T17:00",
      "2026-09-30T17:00",
    ]);
    expect(occ[0]!.start).toBe("2026-09-07T13:00:00.000Z");
    expect(occ[0]!.end).toBe("2026-09-07T14:30:00.000Z");
    expect(occ.every((o) => o.status === "scheduled" && !o.isException)).toBe(true);
  });

  it("keeps 17:00 on the wall clock across a DST change (New York)", () => {
    const s = series({
      timeZone: "America/New_York",
      startLocal: "2026-10-26T17:00",
      rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=3",
    });
    const occ = expandSeries(s, { from: "2026-10-01T00:00:00Z", to: "2026-12-01T00:00:00Z" });
    expect(occ.map((o) => o.start)).toEqual([
      "2026-10-26T21:00:00.000Z", // EDT (−4)
      "2026-11-02T22:00:00.000Z", // EST (−5)
      "2026-11-09T22:00:00.000Z",
    ]);
    expect(occ.map((o) => o.startLocal.slice(11))).toEqual(["17:00", "17:00", "17:00"]);
  });

  it("keeps elapsed duration when a session spans the fall-back hour", () => {
    // Europe/London, 00:30 for 2h on the night clocks go back: ends 01:30 GMT after 2 real hours.
    const s = series({
      timeZone: "Europe/London",
      startLocal: "2026-10-25T00:30",
      durationMinutes: 120,
      rrule: "FREQ=DAILY;COUNT=1",
    });
    const [o] = expandSeries(s, { from: "2026-10-24T00:00:00Z", to: "2026-10-27T00:00:00Z" });
    expect(o!.start).toBe("2026-10-24T23:30:00.000Z");
    expect(Date.parse(o!.end) - Date.parse(o!.start)).toBe(2 * 3600_000);
  });

  it("shifts an occurrence in the spring-forward gap to after the jump", () => {
    const s = series({
      timeZone: "America/New_York",
      startLocal: "2026-03-01T02:30",
      rrule: "FREQ=WEEKLY;BYDAY=SU;COUNT=3",
      durationMinutes: 60,
    });
    const occ = expandSeries(s, { from: "2026-02-28T00:00:00Z", to: "2026-03-20T00:00:00Z" });
    expect(occ.map((o) => utcToLocal(o.start, "America/New_York"))).toEqual([
      "2026-03-01T02:30",
      "2026-03-08T03:30",
      "2026-03-15T02:30",
    ]);
  });

  it("returns only occurrences overlapping the range (a session in progress counts)", () => {
    const occ = expandSeries(series(), {
      from: "2026-09-07T14:00:00Z",
      to: "2026-09-08T00:00:00Z",
    });
    expect(occ).toHaveLength(1);
  });

  it("skips occurrences in term breaks and outside the season", () => {
    const breaks: CalendarBreak[] = [
      {
        id: "brk_mid" as Id<"calendarBreak">,
        kind: "term_break",
        name: "Mid-term break",
        startsOn: "2026-09-14",
        endsOn: "2026-09-18",
        closed: false,
      },
    ];
    const calendar = { name: "2026/27", startsOn: "2026-09-08", endsOn: "2027-06-30", breaks };
    const occ = expandSeries(series(), { ...window, calendar });
    expect(occ.find((o) => o.key === "2026-09-07T17:00")).toMatchObject({
      status: "skipped",
      reason: "Outside 2026/27",
    });
    expect(occ.filter((o) => o.reason === "Mid-term break").map((o) => o.key)).toEqual([
      "2026-09-14T17:00",
      "2026-09-16T17:00",
    ]);
    expect(expandSeries(series(), { ...window, calendar, includeInactive: false })).toHaveLength(5);
    // With skipBreaks off they're scheduled (the conflict engine warns instead).
    const kept = expandSeries(series({ skipBreaks: false }), { ...window, calendar });
    expect(kept.filter((o) => o.status === "scheduled")).toHaveLength(7);
    expect(occurrencesInBreaks(kept, breaks)).toHaveLength(2);
  });

  it("applies cancelled and moved exceptions", () => {
    const s = series({
      exceptions: {
        "2026-09-09T17:00": { kind: "cancelled", reason: "Pitch maintenance" },
        "2026-09-14T17:00": {
          kind: "moved",
          startLocal: "2026-09-15T18:00",
          durationMinutes: 60,
          resourceIds: [PITCH2.id],
        },
      },
    });
    const occ = expandSeries(s, window);
    expect(occ.find((o) => o.key === "2026-09-09T17:00")).toMatchObject({
      status: "cancelled",
      reason: "Pitch maintenance",
      isException: true,
    });
    const moved = occ.find((o) => o.key === "2026-09-14T17:00")!;
    expect(moved).toMatchObject({
      startLocal: "2026-09-15T18:00",
      endLocal: "2026-09-15T19:00",
      resourceIds: [PITCH2.id],
    });
  });

  it("finds a moved occurrence whose original slot is outside the window", () => {
    const s = series({
      exceptions: {
        "2026-09-30T17:00": { kind: "moved", startLocal: "2026-10-10T09:00", durationMinutes: 90 },
      },
    });
    const occ = expandSeries(s, { from: "2026-10-10T00:00:00Z", to: "2026-10-11T00:00:00Z" });
    expect(occ.map((o) => o.key)).toEqual(["2026-09-30T17:00"]);
  });

  it("knows its own occurrence keys", () => {
    expect(isOccurrenceKey(series(), "2026-09-09T17:00")).toBe(true);
    expect(isOccurrenceKey(series(), "2026-09-10T17:00")).toBe(false);
    expect(firstKeyFrom(series(), new Date("2026-09-08T00:00:00Z"))).toBe("2026-09-09T17:00");
  });
});

describe("applySeriesEdit", () => {
  const now = new Date("2026-09-01T00:00:00Z");
  const opts = { now, newSeriesId: "ser_new" as Id<"series"> };

  it("this: records a moved exception and bumps the version", () => {
    const r = applySeriesEdit(
      series(),
      "2026-09-09T17:00",
      "this",
      { startLocal: "2026-09-09T18:00" },
      opts,
    );
    if (!r.ok) throw new Error(r.reason);
    expect(r.updated.exceptions["2026-09-09T17:00"]).toEqual({
      kind: "moved",
      startLocal: "2026-09-09T18:00",
      durationMinutes: 90,
    });
    expect(r.updated.version).toBe(2);
    expect(r.created).toBeNull();
  });

  it("this: cancels one occurrence", () => {
    const r = applySeriesEdit(
      series(),
      "2026-09-09T17:00",
      "this",
      { cancel: { reason: "Rain" } },
      opts,
    );
    if (!r.ok) throw new Error(r.reason);
    expect(
      expandSeries(r.updated, { from: "2026-09-09T00:00:00Z", to: "2026-09-10T00:00:00Z" })[0]!
        .status,
    ).toBe("cancelled");
  });

  it("all: shifts the rule, weekdays and exceptions (same day)", () => {
    const s = series({ exceptions: { "2026-09-21T17:00": { kind: "cancelled", reason: null } } });
    const r = applySeriesEdit(
      s,
      "2026-09-09T17:00",
      "all",
      { startLocal: "2026-09-09T18:30" },
      opts,
    );
    if (!r.ok) throw new Error(r.reason);
    expect(r.updated.startLocal).toBe("2026-09-07T18:30");
    expect(r.updated.exceptions).toHaveProperty(["2026-09-21T18:30"]);
    expect(
      expandSeries(r.updated, { from: "2026-09-01T00:00:00Z", to: "2026-09-10T00:00:00Z" }).map(
        (o) => o.startLocal,
      ),
    ).toEqual(["2026-09-07T18:30", "2026-09-09T18:30"]);
  });

  it("all: dragging to the next day moves every weekday", () => {
    const r = applySeriesEdit(
      series(),
      "2026-09-09T17:00",
      "all",
      { startLocal: "2026-09-10T17:00" },
      opts,
    );
    if (!r.ok) throw new Error(r.reason);
    expect(r.updated.rrule).toContain("BYDAY=TU,TH");
    expect(
      expandSeries(r.updated, { from: "2026-09-01T00:00:00Z", to: "2026-09-12T00:00:00Z" }).map(
        (o) => o.startLocal,
      ),
    ).toEqual(["2026-09-08T17:00", "2026-09-10T17:00"]);
  });

  it("all: a late-evening shift that crosses midnight moves the weekday", () => {
    const r = applySeriesEdit(
      series(),
      "2026-09-07T17:00",
      "all",
      { startLocal: "2026-09-08T01:00" },
      opts,
    );
    if (!r.ok) throw new Error(r.reason);
    expect(r.updated.rrule).toContain("BYDAY=TU,TH");
  });

  it("following: splits the series and moves later exceptions", () => {
    const s = series({
      exceptions: {
        "2026-09-07T17:00": { kind: "cancelled", reason: null },
        "2026-09-21T17:00": { kind: "cancelled", reason: null },
      },
    });
    const r = applySeriesEdit(
      s,
      "2026-09-14T17:00",
      "following",
      { startLocal: "2026-09-14T16:00", resourceIds: [PITCH2.id] },
      opts,
    );
    if (!r.ok) throw new Error(r.reason);
    expect(r.appliedScope).toBe("following");
    const head = expandSeries(r.updated, {
      from: "2026-09-01T00:00:00Z",
      to: "2026-12-31T00:00:00Z",
    });
    expect(head.map((o) => o.key)).toEqual(["2026-09-07T17:00", "2026-09-09T17:00"]);
    expect(Object.keys(r.updated.exceptions)).toEqual(["2026-09-07T17:00"]);
    const tail = r.created!;
    expect(tail).toMatchObject({
      id: "ser_new",
      startLocal: "2026-09-14T16:00",
      resourceIds: [PITCH2.id],
      version: 1,
    });
    expect(Object.keys(tail.exceptions)).toEqual(["2026-09-21T16:00"]);
    const tailOcc = expandSeries(tail, {
      from: "2026-09-01T00:00:00Z",
      to: "2026-12-31T00:00:00Z",
    });
    expect(tailOcc[0]!.startLocal).toBe("2026-09-14T16:00");
    expect(tailOcc.at(-1)!.startLocal).toBe("2026-12-16T16:00");
    // No occurrence is lost or duplicated by the split.
    expect(head.length + tailOcc.length).toBe(
      expandSeries(s, { from: "2026-09-01T00:00:00Z", to: "2026-12-31T00:00:00Z" }).length,
    );
  });

  it("following: COUNT-bounded series keep their total", () => {
    const s = series({ rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=10" });
    const r = applySeriesEdit(s, "2026-09-21T17:00", "following", { durationMinutes: 60 }, opts);
    if (!r.ok) throw new Error(r.reason);
    const range = { from: "2026-09-01T00:00:00Z", to: "2027-06-01T00:00:00Z" };
    expect(expandSeries(r.updated, range)).toHaveLength(2);
    expect(expandSeries(r.created!, range)).toHaveLength(8);
    expect(r.created!.durationMinutes).toBe(60);
  });

  it("all on a series with history is applied from the next occurrence (history untouched)", () => {
    const later = new Date("2026-09-15T00:00:00Z");
    const r = applySeriesEdit(
      series(),
      "2026-09-21T17:00",
      "all",
      { startLocal: "2026-09-21T18:00" },
      { ...opts, now: later },
    );
    if (!r.ok) throw new Error(r.reason);
    expect(r.appliedScope).toBe("following");
    const past = expandSeries(r.updated, {
      from: "2026-09-01T00:00:00Z",
      to: "2026-09-15T00:00:00Z",
    });
    expect(past.map((o) => o.startLocal)).toEqual([
      "2026-09-07T17:00",
      "2026-09-09T17:00",
      "2026-09-14T17:00",
    ]);
    expect(r.created!.startLocal).toBe("2026-09-16T18:00");
  });

  it("refuses to edit the past or move into it", () => {
    const later = new Date("2026-09-10T00:00:00Z");
    const a = applySeriesEdit(
      series(),
      "2026-09-09T17:00",
      "this",
      { startLocal: "2026-09-11T17:00" },
      { ...opts, now: later },
    );
    expect(a).toMatchObject({ ok: false, reason: expect.stringMatching(/already started/) });
    const b = applySeriesEdit(
      series(),
      "2026-09-14T17:00",
      "this",
      { startLocal: "2026-09-09T17:00" },
      { ...opts, now: later },
    );
    expect(b).toMatchObject({ ok: false, reason: expect.stringMatching(/past/) });
    const c = applySeriesEdit(series(), "2026-09-15T17:00", "this", {}, opts);
    expect(c).toMatchObject({ ok: false });
  });

  it("cancelling all/following ends the series", () => {
    const r = applySeriesEdit(
      series(),
      "2026-09-14T17:00",
      "following",
      { cancel: { reason: null } },
      opts,
    );
    if (!r.ok) throw new Error(r.reason);
    expect(
      expandSeries(r.updated, { from: "2026-09-01T00:00:00Z", to: "2027-01-01T00:00:00Z" }),
    ).toHaveLength(2);
    expect(endSeriesBefore(series(), "2026-09-07T17:00")).toBeNull();
  });
});

// --- conflicts ------------------------------------------------------------------------

describe("detectConflicts", () => {
  it("flags a venue double-booking with who holds it", () => {
    const other = slot({
      id: "evt_2",
      title: "U12 Girls training",
      teamId: "tea_u12g" as Id<"team">,
      coachStaffIds: ["stf_lina" as Id<"staff">],
    });
    const c = detectConflicts(slot({ id: "evt_1" }), ctx({ slots: [other] }));
    expect(c[0]).toMatchObject({
      kind: "venue_double_booked",
      severity: "block",
      withSlotId: "evt_2",
    });
    expect(c[0]!.message).toBe(
      "Downtown Sports Park · Pitch 1 is booked 17:00–18:30 by U12 Girls training",
    );
  });

  it("treats a parent and its child as the same space, siblings as separate", () => {
    expect(resourcesOverlap(PITCH1A.id, PITCH1.id, RESOURCES)).toBe(true);
    expect(resourcesOverlap(PITCH1A.id, PARK.id, RESOURCES)).toBe(true);
    expect(resourcesOverlap(PITCH1.id, PITCH2.id, RESOURCES)).toBe(false);
    const half = slot({
      id: "evt_2",
      teamId: "tea_u12g" as Id<"team">,
      resourceIds: [PITCH1A.id],
      coachStaffIds: [],
    });
    expect(
      detectConflicts(slot({ id: "evt_1" }), ctx({ slots: [half] })).map((c) => c.kind),
    ).toContain("venue_double_booked");
    const other = slot({
      id: "evt_3",
      teamId: "tea_u12g" as Id<"team">,
      resourceIds: [PITCH2.id],
      coachStaffIds: [],
    });
    expect(detectConflicts(slot({ id: "evt_1" }), ctx({ slots: [other] }))).toEqual([]);
  });

  it("allows back-to-back sessions (end is exclusive)", () => {
    const before = slot({
      id: "evt_0",
      start: "2026-10-12T11:30:00.000Z",
      end: "2026-10-12T13:00:00.000Z",
    });
    expect(detectConflicts(slot({ id: "evt_1" }), ctx({ slots: [before] }))).toEqual([]);
  });

  it("ignores cancelled sessions and the slot itself", () => {
    const cancelled = slot({ id: "evt_2", status: "cancelled" });
    expect(
      detectConflicts(slot({ id: "evt_1" }), ctx({ slots: [cancelled, slot({ id: "evt_1" })] })),
    ).toEqual([]);
  });

  it("flags a coach double-booking across venues", () => {
    const other = slot({
      id: "evt_2",
      title: "Tennis squad",
      teamId: "tea_tennis" as Id<"team">,
      resourceIds: [PITCH2.id],
      start: "2026-10-12T14:00:00.000Z",
      end: "2026-10-12T15:00:00.000Z",
    });
    const c = detectConflicts(slot({ id: "evt_1" }), ctx({ slots: [other] }));
    expect(c).toEqual([
      expect.objectContaining({
        kind: "coach_double_booked",
        severity: "block",
        staffId: "stf_omar",
        message: "Coach Omar is coaching Tennis squad 18:00–19:00",
      }),
    ]);
  });

  it("warns when athletes are in two teams at once", () => {
    const shared = athletes("u10_", 3);
    const other = slot({
      id: "evt_2",
      title: "Development squad",
      teamId: "tea_dev" as Id<"team">,
      resourceIds: [PITCH2.id],
      coachStaffIds: [],
    });
    const c = detectConflicts(
      slot({ id: "evt_1" }),
      ctx({
        slots: [other],
        rosters: { ...ctx().rosters, tea_dev: [...shared, "ath_x" as Id<"athlete">] },
      }),
    );
    expect(c).toEqual([
      expect.objectContaining({
        kind: "athlete_double_booked",
        severity: "warn",
        athleteIds: shared,
      }),
    ]);
    expect(c[0]!.message).toMatch(/^3 athletes are also in Development squad/);
  });

  it("fills shared resources up to capacity", () => {
    const swim = slot({
      id: "evt_2",
      title: "Squad A",
      teamId: "tea_swim" as Id<"team">,
      resourceIds: [POOL.id],
      coachStaffIds: [],
    });
    const fits = slot({
      id: "evt_1",
      teamId: "tea_swim" as Id<"team">,
      resourceIds: [POOL.id],
      coachStaffIds: [],
    });
    expect(
      detectConflicts({ ...fits, teamId: "tea_swim" as Id<"team"> }, ctx({ slots: [swim] })),
    ).toEqual([]); // 8 + 8
    const tooMany = { ...fits, teamId: "tea_swim2" as Id<"team"> }; // 8 + 14 > 20
    expect(detectConflicts(tooMany, ctx({ slots: [swim] }))[0]).toMatchObject({
      kind: "capacity",
      severity: "block",
    });
  });

  it("warns when a roster is larger than an exclusive space", () => {
    const c = detectConflicts(slot({ id: "evt_1", resourceIds: [PITCH1A.id] }), ctx());
    expect(c).toEqual([expect.objectContaining({ kind: "capacity", severity: "warn" })]);
  });

  it("blocks outside the season and on closed days; warns in term breaks", () => {
    const season = { name: "2026/27", startsOn: "2026-09-01", endsOn: "2027-06-30" };
    const breaks: CalendarBreak[] = [
      {
        id: "brk_1" as Id<"calendarBreak">,
        kind: "term_break",
        name: "Autumn half-term",
        startsOn: "2026-10-12",
        endsOn: "2026-10-16",
        closed: false,
      },
      {
        id: "brk_2" as Id<"calendarBreak">,
        kind: "public_holiday",
        name: "National Day",
        startsOn: "2026-12-02",
        endsOn: "2026-12-03",
        closed: true,
      },
    ];
    expect(detectConflicts(slot({ id: "e" }), ctx({ season, breaks }))).toEqual([
      expect.objectContaining({
        kind: "term_break",
        severity: "warn",
        message: "Falls in Autumn half-term",
      }),
    ]);
    const holiday = slot({ id: "e", start: "2026-12-02T13:00:00Z", end: "2026-12-02T14:00:00Z" });
    expect(detectConflicts(holiday, ctx({ season, breaks }))[0]).toMatchObject({
      kind: "term_break",
      severity: "block",
    });
    const summer = slot({ id: "e", start: "2027-07-05T13:00:00Z", end: "2027-07-05T14:00:00Z" });
    expect(detectConflicts(summer, ctx({ season, breaks }))[0]).toMatchObject({
      kind: "outside_season",
      severity: "block",
    });
  });

  it("uses the academy-local date for season edges (late UTC = next local day)", () => {
    const season = { name: "2026/27", startsOn: "2026-09-01", endsOn: "2027-06-30" };
    // 2027-06-30T21:00Z is 01:00 on 1 July in Dubai → outside.
    const s = slot({ id: "e", start: "2027-06-30T21:00:00Z", end: "2027-06-30T22:00:00Z" });
    expect(detectConflicts(s, ctx({ season }))[0]).toMatchObject({ kind: "outside_season" });
  });

  it("warns when a coach's synced calendar is busy — without any title", () => {
    const busy: FreeBusyBlock[] = [
      {
        staffId: "stf_omar" as Id<"staff">,
        provider: "google",
        start: "2026-10-12T14:00:00Z",
        end: "2026-10-12T15:00:00Z",
      },
    ];
    const c = detectConflicts(slot({ id: "e" }), ctx({ busy }));
    expect(c).toEqual([
      expect.objectContaining({
        kind: "coach_unavailable",
        severity: "warn",
        message: "Coach Omar's calendar shows busy 18:00–19:00",
      }),
    ]);
  });

  it("says a coach is away for an availability exception (not a calendar)", () => {
    const busy = [
      {
        staffId: "stf_omar" as Id<"staff">,
        provider: "exception",
        start: "2026-10-12T00:00:00Z",
        end: "2026-10-13T00:00:00Z",
      },
    ] as unknown as FreeBusyBlock[];
    expect(detectConflicts(slot({ id: "e" }), ctx({ busy }))[0]?.message).toMatch(
      /^Coach Omar is away /,
    );
  });

  it("checks availability exceptions", () => {
    const ok = { from: "2026-11-01", until: "2026-11-03", reason: "leave" };
    expect(exceptionProblems(ok, "2026-10-24")).toEqual([]);
    expect(exceptionProblems({ ...ok, reason: "holiday" }, "2026-10-24")).toHaveLength(1);
    expect(exceptionProblems({ ...ok, until: "2026-10-30" }, "2026-10-24")).toContain(
      "The last day is before the first",
    );
    expect(exceptionProblems(ok, "2026-11-04")).toContain("The exception is already over");
    expect(exceptionProblems({ ...ok, from: "2026-02-30" }, "2026-10-24")).toEqual([
      "Dates are YYYY-MM-DD",
    ]);
    expect(exceptionProblems({ ...ok, until: "2027-06-01" }, "2026-10-24")).toHaveLength(1);
  });

  it("refuses the past and an inverted range", () => {
    expect(
      detectConflicts(slot({ id: "e" }), ctx({ now: new Date("2026-10-13T00:00:00Z") }))[0],
    ).toMatchObject({ kind: "in_the_past", severity: "block" });
    expect(detectConflicts(slot({ id: "e", end: "2026-10-12T13:00:00.000Z" }), ctx())).toEqual([
      expect.objectContaining({ kind: "invalid_time" }),
    ]);
  });

  it("runs pluggable checks (ratio) through the RatioGuard interface", () => {
    const c = detectConflicts(
      slot({ id: "e" }),
      ctx({ checks: [ratioCheck(simpleRatioGuard(8))] }),
    );
    expect(c).toEqual([
      expect.objectContaining({
        kind: "ratio",
        severity: "warn",
        message: "13 athletes need 2 coaches at 1:8 — 1 assigned",
      }),
    ]);
    const none = detectConflicts(
      slot({ id: "e", coachStaffIds: [] }),
      ctx({ checks: [ratioCheck(simpleRatioGuard(8))] }),
    );
    expect(none[0]).toMatchObject({ kind: "ratio", severity: "block" });
  });

  it("orders blocking conflicts before warnings", () => {
    const busy: FreeBusyBlock[] = [
      {
        staffId: "stf_omar" as Id<"staff">,
        provider: "microsoft",
        start: "2026-10-12T13:00:00Z",
        end: "2026-10-12T13:30:00Z",
      },
    ];
    const other = slot({ id: "evt_2", teamId: "tea_u12g" as Id<"team">, coachStaffIds: [] });
    const c = detectConflicts(slot({ id: "e" }), ctx({ busy, slots: [other] }));
    expect(c.map((x) => x.severity)).toEqual(["block", "warn"]);
  });
});

describe("previewMove", () => {
  const other = slot({
    id: "evt_2",
    title: "U12 Girls training",
    teamId: "tea_u12g" as Id<"team">,
    coachStaffIds: [],
    start: "2026-10-12T15:00:00Z",
    end: "2026-10-12T16:30:00Z",
  });

  it("is clear when the new slot is free", () => {
    const p = previewMove(
      slot({ id: "evt_1" }),
      "2026-10-12T11:00:00Z",
      "2026-10-12T12:30:00Z",
      ctx({ slots: [other] }),
    );
    expect(p).toMatchObject({
      blocked: false,
      needsAcknowledgement: false,
      reason: null,
      conflicts: [],
    });
    expect(p.candidate.start).toBe("2026-10-12T11:00:00.000Z");
  });

  it("returns the reason when the drop target is taken", () => {
    const p = previewMove(
      slot({ id: "evt_1" }),
      "2026-10-12T15:30:00Z",
      "2026-10-12T17:00:00Z",
      ctx({ slots: [other] }),
    );
    expect(p.blocked).toBe(true);
    expect(p.reason).toBe(
      "Downtown Sports Park · Pitch 1 is booked 19:00–20:30 by U12 Girls training",
    );
  });

  it("moving onto another resource clears the clash", () => {
    const p = previewMove(
      slot({ id: "evt_1" }),
      "2026-10-12T15:30:00Z",
      "2026-10-12T17:00:00Z",
      ctx({ slots: [other] }),
      { resourceIds: [PITCH2.id] },
    );
    expect(p.blocked).toBe(false);
  });

  it("needs acknowledgement for warnings only", () => {
    const busy: FreeBusyBlock[] = [
      {
        staffId: "stf_omar" as Id<"staff">,
        provider: "google",
        start: "2026-10-12T11:00:00Z",
        end: "2026-10-12T11:30:00Z",
      },
    ];
    const p = previewMove(
      slot({ id: "evt_1" }),
      "2026-10-12T11:00:00Z",
      "2026-10-12T12:00:00Z",
      ctx({ busy }),
    );
    expect(p).toMatchObject({ blocked: false, needsAcknowledgement: true });
  });
});

describe("detectAllConflicts", () => {
  it("annotates every clashing slot on a board", () => {
    const a = slot({ id: "a" });
    const b = slot({
      id: "b",
      teamId: "tea_u12g" as Id<"team">,
      coachStaffIds: [],
      start: "2026-10-12T14:00:00Z",
      end: "2026-10-12T15:00:00Z",
    });
    const c = slot({
      id: "c",
      teamId: "tea_u12g" as Id<"team">,
      coachStaffIds: [],
      resourceIds: [PITCH2.id],
      start: "2026-10-13T14:00:00Z",
      end: "2026-10-13T15:00:00Z",
    });
    const map = detectAllConflicts([a, b, c], ctx());
    expect([...map.keys()].sort()).toEqual(["a", "b"]);
    expect(map.get("a")![0]!.withSlotId).toBe("b");
    expect(map.get("b")![0]!.withSlotId).toBe("a");
  });
});

// --- availability ---------------------------------------------------------------------

describe("free/busy", () => {
  const omar = "stf_omar" as Id<"staff">;

  it("keeps only times from a provider response (titles never survive)", () => {
    const raw = [
      {
        start: "2026-10-12T10:00:00Z",
        end: "2026-10-12T11:00:00Z",
        summary: "Dentist",
        attendees: ["x@y.z"],
      },
      { start: "2026-10-12T10:30:00Z", end: "2026-10-12T12:00:00Z", summary: "Private" },
      { start: "bad", end: "2026-10-12T12:00:00Z" },
      { start: "2026-10-12T13:00:00Z", end: "2026-10-12T13:00:00Z" },
    ];
    const blocks = toFreeBusy(omar, "google", raw);
    expect(blocks).toEqual([
      {
        staffId: omar,
        provider: "google",
        start: "2026-10-12T10:00:00.000Z",
        end: "2026-10-12T12:00:00.000Z",
      },
    ]);
    expect(JSON.stringify(blocks)).not.toMatch(/Dentist|Private|attendees/);
  });

  it("merges touching blocks per staff member only", () => {
    const b = (staffId: string, s: string, e: string): FreeBusyBlock => ({
      staffId: staffId as Id<"staff">,
      provider: "microsoft",
      start: s,
      end: e,
    });
    const merged = mergeBusy([
      b("stf_a", "2026-10-12T10:00:00Z", "2026-10-12T11:00:00Z"),
      b("stf_a", "2026-10-12T11:00:00Z", "2026-10-12T12:00:00Z"),
      b("stf_b", "2026-10-12T10:30:00Z", "2026-10-12T10:45:00Z"),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.find((x) => x.staffId === "stf_a")!.end).toBe("2026-10-12T12:00:00Z");
  });

  it("finds overlaps and free windows", () => {
    const blocks = toFreeBusy(omar, "google", [
      { start: "2026-10-12T10:00:00Z", end: "2026-10-12T11:00:00Z" },
      { start: "2026-10-12T11:10:00Z", end: "2026-10-12T12:00:00Z" },
    ]);
    expect(
      busyOverlapping(omar, "2026-10-12T10:59:00Z", "2026-10-12T11:05:00Z", blocks),
    ).toHaveLength(1);
    expect(
      busyOverlapping(omar, "2026-10-12T11:00:00Z", "2026-10-12T11:10:00Z", blocks),
    ).toHaveLength(0);
    expect(
      busyOverlapping(
        "stf_x" as Id<"staff">,
        "2026-10-12T10:00:00Z",
        "2026-10-12T12:00:00Z",
        blocks,
      ),
    ).toHaveLength(0);
    expect(freeWindows(omar, "2026-10-12T09:00:00Z", "2026-10-12T13:00:00Z", blocks)).toEqual([
      { start: "2026-10-12T09:00:00.000Z", end: "2026-10-12T10:00:00.000Z" },
      { start: "2026-10-12T12:00:00.000Z", end: "2026-10-12T13:00:00.000Z" },
    ]);
  });

  it("masks accounts and knows when push channels need renewing", () => {
    expect(maskAccount("omar.haddad@gmail.com")).toBe("o•••@gmail.com");
    expect(maskAccount("nope")).toBe("•••");
    const now = new Date("2026-10-12T00:00:00Z");
    expect(
      channelNeedsRenewal({ status: "connected", channelExpiresAt: "2026-10-12T20:00:00Z" }, now),
    ).toBe(true);
    expect(
      channelNeedsRenewal({ status: "connected", channelExpiresAt: "2026-10-15T00:00:00Z" }, now),
    ).toBe(false);
    expect(
      channelNeedsRenewal(
        { status: "disconnected", channelExpiresAt: "2026-10-12T01:00:00Z" },
        now,
      ),
    ).toBe(false);
  });
});

// --- season calendar -------------------------------------------------------------------

describe("season calendar", () => {
  const breaks: CalendarBreak[] = [
    {
      id: "brk_a" as Id<"calendarBreak">,
      kind: "term_break",
      name: "Winter break",
      startsOn: "2026-12-20",
      endsOn: "2027-01-03",
      closed: false,
    },
    {
      id: "brk_b" as Id<"calendarBreak">,
      kind: "public_holiday",
      name: "New Year",
      startsOn: "2027-01-01",
      endsOn: "2027-01-01",
      closed: true,
    },
  ];
  it("finds the break on a date, closures first", () => {
    expect(breakOn("2026-12-25", breaks)!.name).toBe("Winter break");
    expect(breakOn("2027-01-01", breaks)!.name).toBe("New Year");
    expect(breakOn("2026-12-19", breaks)).toBeNull();
  });
  it("validates breaks against the season", () => {
    const season = { name: "2026/27", startsOn: "2026-09-01", endsOn: "2027-06-30" };
    expect(
      validateBreak({ name: "X", startsOn: "2026-10-01", endsOn: "2026-10-02" }, season),
    ).toBeNull();
    expect(
      validateBreak({ name: "X", startsOn: "2026-10-02", endsOn: "2026-10-01" }, season),
    ).toMatch(/end on or after/);
    expect(
      validateBreak({ name: "X", startsOn: "2027-07-01", endsOn: "2027-07-02" }, season),
    ).toMatch(/inside/);
  });
});

// --- ICS -------------------------------------------------------------------------------

describe("ICS feeds", () => {
  it("escapes, folds and formats per RFC 5545", () => {
    expect(icsEscape("Pitch 1, North; bring\\kit\nnow")).toBe(
      "Pitch 1\\, North\\; bring\\\\kit\\nnow",
    );
    expect(icsDateTime("2026-10-12T13:00:00.000Z")).toBe("20261012T130000Z");
    const long = `SUMMARY:${"é".repeat(60)}`;
    const folded = foldLine(long);
    for (const part of folded.split("\r\n"))
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(long);
  });

  it("builds a feed with first names only and UTC times", () => {
    const events = feedEvents([
      {
        id: "evt_001",
        start: "2026-10-12T13:00:00.000Z",
        end: "2026-10-12T14:30:00.000Z",
        status: "scheduled",
        kindLabel: "Training",
        teamName: "U10 Boys",
        venue: "Downtown Sports Park · Pitch 1",
        version: 3,
        updatedAt: "2026-10-01T08:00:00.000Z",
        firstNames: ["Adam Haddad"],
      },
      {
        id: "evt_002",
        start: "2026-10-14T13:00:00.000Z",
        end: "2026-10-14T14:30:00.000Z",
        status: "cancelled",
        kindLabel: "Training",
        teamName: "U10 Boys",
        venue: null,
        version: 2,
        updatedAt: "2026-10-02T08:00:00.000Z",
      },
    ]);
    const ics = buildIcs({
      name: "Adam's sessions",
      timeZone: "Asia/Dubai",
      events,
      now: new Date("2026-10-05T00:00:00Z"),
    });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("SUMMARY:Adam · U10 Boys training");
    expect(ics).not.toContain("Haddad");
    expect(ics).toContain("UID:evt_001@academorix.app");
    expect(ics).toContain("DTSTART:20261012T130000Z");
    expect(ics).toContain("LOCATION:Downtown Sports Park · Pitch 1");
    expect(ics).toContain("SEQUENCE:3");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("X-WR-CALNAME:Adam's sessions");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });

  it("puts the token in the query, never a path segment, and offers webcal / Google links (trace leak f2)", () => {
    const url = feedUrl("https://cal.academorix.app/", "cal_1" as Id<"calendarFeed">, "tok");
    expect(url).toBe("https://cal.academorix.app/feeds/cal_1.ics?t=tok");
    for (const segment of new URL(url).pathname.split("/")) expect(segment).not.toContain("tok");
    expect(new URL(url).searchParams.get(FEED_TOKEN_PARAM)).toBe("tok");
    expect(legacyFeedUrl("https://cal.academorix.app", "cal_1" as Id<"calendarFeed">, "tok")).toBe(
      "https://cal.academorix.app/feeds/cal_1/tok.ics",
    );
    expect(webcalUrl(url)).toBe("webcal://cal.academorix.app/feeds/cal_1.ics?t=tok");
    expect(googleSubscribeUrl(url)).toContain("calendar.google.com");
    expect(firstNameOnly("  Layla   Al Mansoori ")).toBe("Layla");
  });

  it("builds one-event Google / Outlook links and a CANCEL method", () => {
    const e = {
      title: "U10 Training",
      start: "2026-10-12T13:00:00.000Z",
      end: "2026-10-12T14:00:00.000Z",
      location: "Pitch 2",
    };
    const l = addToCalendarLinks(e);
    expect(l.google).toContain("dates=20261012T130000Z%2F20261012T140000Z");
    expect(l.google).toContain("text=U10%20Training");
    expect(l.outlook).toContain("startdt=2026-10-12T13%3A00%3A00.000Z");
    const ics = buildIcs({
      name: "x",
      timeZone: "UTC",
      now: new Date(),
      method: "CANCEL",
      events: [],
    });
    expect(ics).toContain("METHOD:CANCEL");
  });
});
