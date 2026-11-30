import type {
  FacilityCheckContext,
  FacilityProfile,
  Id,
  ScheduleSlot,
  SchedulingResource,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { availabilityRuns } from "../actions/hire-availability.action";

/*
 * The public "free / not available" answer (ACA-1239) is pure over the clash-check context: these cases pin what a
 * visitor sees without a database. Zone UTC, so the instants read as the wall clock.
 */

const PITCH = "res_pitch" as Id<"resource">;
const HALF = "res_half" as Id<"resource">;

const resource = (id: Id<"resource">, parentId: Id<"resource"> | null): SchedulingResource => ({
  id,
  kind: "pitch",
  name: id === PITCH ? "Pitch 1" : "Half A",
  branchScopeId: "scp_branch" as Id<"scope">,
  parentId,
  capacity: null,
  shared: false,
  staffId: null,
  sportKeys: [],
  order: 0,
});

const hours: FacilityProfile = {
  resourceId: PITCH,
  openingHours: Array.from({ length: 7 }, () => [{ open: "08:00", close: "22:00" }]),
  pricing: null,
  publicBooking: {
    enabled: false,
    slotMinutes: 60,
    minMinutes: 60,
    maxMinutes: 120,
    horizonDays: 14,
    cancelHours: 24,
  },
  notes: null,
  version: 1,
};

const session = (start: string, end: string, on: Id<"resource">): ScheduleSlot => ({
  id: "evt_site_0",
  title: "",
  teamId: "tea_site_0" as Id<"team">,
  start,
  end,
  resourceIds: [on],
  coachStaffIds: [],
});

const ctx = (over: Partial<FacilityCheckContext> = {}): FacilityCheckContext => ({
  resources: [resource(PITCH, null), resource(HALF, PITCH)],
  profiles: [hours],
  blocks: [],
  bookings: [],
  sessions: [session("2027-03-02T10:00:00.000Z", "2027-03-02T12:00:00.000Z", PITCH)],
  rosters: { tea_site_0: [] },
  timeZone: "UTC",
  breaks: [],
  ...over,
});

const DAY_START = "2027-03-02T00:00:00.000Z";
const DAY_END = "2027-03-03T00:00:00.000Z";
const terms = { minMinutes: 60, leadMinHours: 0, leadMaxDays: 30 };
const at = (hhmm: string) => `2027-03-02T${hhmm}:00.000Z`;
const short = (runs: { start: string; end: string; free: boolean }[]) =>
  runs.map((r) => `${r.start.slice(11, 16)}-${r.end.slice(11, 16)} ${r.free ? "free" : "no"}`);

describe("availabilityRuns", () => {
  const now = new Date("2027-03-01T00:00:00.000Z");

  it("is free inside opening hours and not available around a session, joined into runs", () => {
    expect(short(availabilityRuns(PITCH, DAY_START, DAY_END, terms, ctx(), now))).toEqual([
      "00:00-08:00 no",
      "08:00-10:00 free",
      "10:00-12:00 no",
      "12:00-22:00 free",
      "22:00-00:00 no",
    ]);
  });

  it("says nothing about why a time is taken: a run carries times and free only", () => {
    for (const r of availabilityRuns(PITCH, DAY_START, DAY_END, terms, ctx(), now))
      expect(Object.keys(r).sort()).toEqual(["end", "free", "start"]);
  });

  it("marks a free stretch shorter than the shortest hire as not available", () => {
    expect(
      short(availabilityRuns(PITCH, DAY_START, DAY_END, { ...terms, minMinutes: 180 }, ctx(), now)),
    ).toEqual(["00:00-12:00 no", "12:00-22:00 free", "22:00-00:00 no"]);
  });

  it("keeps the booking window: nothing before the lead time or past the furthest day", () => {
    const soon = new Date(at("13:00"));
    expect(
      short(
        availabilityRuns(PITCH, DAY_START, DAY_END, { ...terms, leadMinHours: 2 }, ctx(), soon),
      ),
    ).toEqual(["00:00-15:00 no", "15:00-22:00 free", "22:00-00:00 no"]);
    const far = new Date("2027-02-20T00:00:00.000Z");
    expect(
      availabilityRuns(PITCH, DAY_START, DAY_END, { ...terms, leadMaxDays: 7 }, ctx(), far).every(
        (r) => !r.free,
      ),
    ).toBe(true);
  });

  it("takes a part of the space when the whole space is in use", () => {
    expect(short(availabilityRuns(HALF, DAY_START, DAY_END, terms, ctx(), now))).toEqual([
      "00:00-08:00 no",
      "08:00-10:00 free",
      "10:00-12:00 no",
      "12:00-22:00 free",
      "22:00-00:00 no",
    ]);
  });

  it("is not available on a day the academy is closed, nor under a block", () => {
    const closed = ctx({
      breaks: [
        {
          id: "brk_1" as Id<"calendarBreak">,
          kind: "closure",
          name: "",
          startsOn: "2027-03-02",
          endsOn: "2027-03-02",
          closed: true,
        },
      ],
    });
    expect(availabilityRuns(PITCH, DAY_START, DAY_END, terms, closed, now)).toEqual([
      { start: DAY_START, end: DAY_END, free: false },
    ]);
    const blocked = ctx({
      sessions: [],
      blocks: [
        {
          id: "fbl_1" as Id<"facilityBlock">,
          resourceId: PITCH,
          kind: "maintenance",
          reason: "Re-lining",
          start: at("08:00"),
          end: at("14:00"),
          createdByUserId: "usr_1" as Id<"user">,
          createdAt: "2027-02-01T00:00:00.000Z",
        },
      ],
    });
    expect(short(availabilityRuns(PITCH, DAY_START, DAY_END, terms, blocked, now))).toEqual([
      "00:00-14:00 no",
      "14:00-22:00 free",
      "22:00-00:00 no",
    ]);
  });

  it("is never free in the past", () => {
    const later = new Date("2027-03-05T00:00:00.000Z");
    expect(availabilityRuns(PITCH, DAY_START, DAY_END, terms, ctx(), later)).toEqual([
      { start: DAY_START, end: DAY_END, free: false },
    ]);
  });
});
