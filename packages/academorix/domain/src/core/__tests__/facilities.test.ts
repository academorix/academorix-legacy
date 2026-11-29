import { describe, expect, it } from "vitest";

import type { Id } from "../ids";
import type { ScheduleSlot } from "../../scheduling/conflicts";
import type { SchedulingResource } from "../../scheduling/resources";
import { localDateOf } from "../../scheduling/timezone";
import {
  blackoutSpan,
  checkBooking,
  clockMinutes,
  copyDayHours,
  DEFAULT_OPENING_HOURS,
  DEFAULT_PUBLIC_RULES,
  effectiveHours,
  facilityScheduleSlots,
  familyMayCancel,
  freeStarts,
  isOpenDuring,
  planSubdivision,
  quoteFacility,
  subtractSpans,
  suggestSubdivisionNames,
  utilisationReport,
  validateOpeningHours,
  validatePricing,
  validateProfile,
  WEEKDAY_SET,
  type FacilityBlock,
  type FacilityBooking,
  type FacilityCheckContext,
  type FacilityPricing,
  type FacilityProfile,
  type WeeklyHours,
} from "../../facilities/index";

const TZ = "Asia/Dubai"; // UTC+4, no DST
const localDateOfForTest = (i: string) => localDateOf(i, TZ);
const NOW = new Date("2026-10-05T04:00:00Z"); // Mon 08:00 local

const res = (
  id: string,
  kind: SchedulingResource["kind"],
  parentId: string | null = null,
  extra: Partial<SchedulingResource> = {},
): SchedulingResource => ({
  id: id as Id<"resource">,
  kind,
  name: id.replace("res_", ""),
  branchScopeId: "scp_downtown" as Id<"scope">,
  parentId: parentId as Id<"resource"> | null,
  capacity: null,
  shared: false,
  staffId: null,
  sportKeys: ["football"],
  order: 0,
  ...extra,
});

const venue = res("res_venue", "venue");
const pitch = res("res_pitch", "pitch", "res_venue", { capacity: 24 });
const halfA = res("res_halfA", "pitch", "res_pitch", { capacity: 12 });
const halfB = res("res_halfB", "pitch", "res_pitch", { capacity: 12 });
const pool = res("res_pool", "pool", "res_venue", { capacity: 30, shared: true });
const RESOURCES = [venue, pitch, halfA, halfB, pool];

const PRICING: FacilityPricing = {
  currency: "AED",
  hourlyMinor: 30_000,
  peakHourlyMinor: 45_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4], from: "17:00", to: "21:00" }],
};

const profile = (resourceId: string, p: Partial<FacilityProfile> = {}): FacilityProfile => ({
  resourceId: resourceId as Id<"resource">,
  openingHours: null,
  pricing: null,
  publicBooking: DEFAULT_PUBLIC_RULES,
  notes: null,
  version: 1,
  ...p,
});

const PROFILES: FacilityProfile[] = [
  profile("res_venue", {
    openingHours: DEFAULT_OPENING_HOURS.map((d, i) =>
      i === 5 ? [{ open: "14:00", close: "22:00" }] : d,
    ),
  }),
  profile("res_pitch", {
    pricing: PRICING,
    publicBooking: { ...DEFAULT_PUBLIC_RULES, enabled: true },
  }),
];

// local → UTC in Dubai
const at = (local: string) => new Date(`${local}:00+04:00`).toISOString();

const session = (
  id: string,
  resourceIds: string[],
  start: string,
  end: string,
  teamId = "tea_u10",
): ScheduleSlot => ({
  id,
  title: `Session ${id}`,
  teamId: teamId as Id<"team">,
  start: at(start),
  end: at(end),
  resourceIds: resourceIds as Id<"resource">[],
  coachStaffIds: [],
});

const booking = (
  id: string,
  resourceId: string,
  start: string,
  end: string,
  extra: Partial<FacilityBooking> = {},
): FacilityBooking => ({
  id: id as Id<"facilityBooking">,
  resourceId: resourceId as Id<"resource">,
  kind: "hire",
  status: "confirmed",
  title: "Birthday party",
  start: at(start),
  end: at(end),
  headcount: 10,
  customer: { kind: "external", name: "Hawks FC", email: null, phone: null },
  quote: null,
  orderId: null,
  source: "console",
  createdByUserId: "usr_reem" as Id<"user">,
  createdAt: NOW.toISOString(),
  cancelledAt: null,
  cancelReason: null,
  version: 1,
  ...extra,
});

const ctx = (over: Partial<FacilityCheckContext> = {}): FacilityCheckContext => ({
  resources: RESOURCES,
  profiles: PROFILES,
  blocks: [],
  bookings: [],
  sessions: [],
  rosters: { tea_u10: Array.from({ length: 14 }, (_, i) => `ath_${i}` as Id<"athlete">) },
  timeZone: TZ,
  now: NOW,
  ...over,
});

describe("opening hours", () => {
  it("validates days, times and overlaps", () => {
    expect(validateOpeningHours(DEFAULT_OPENING_HOURS)).toBeNull();
    expect(validateOpeningHours(DEFAULT_OPENING_HOURS.slice(0, 6))).toMatch(/seven/);
    const bad = DEFAULT_OPENING_HOURS.map((d, i) =>
      i === 2 ? [{ open: "22:00", close: "06:00" }] : d,
    );
    expect(validateOpeningHours(bad)).toMatch(/^Tue/);
    const overlap = DEFAULT_OPENING_HOURS.map((d, i) =>
      i === 1
        ? [
            { open: "06:00", close: "12:00" },
            { open: "11:00", close: "20:00" },
          ]
        : d,
    );
    expect(validateOpeningHours(overlap)).toMatch(/overlap/);
    expect(clockMinutes("24:00")).toBe(1440);
  });

  it("copyDayHours copies Monday to weekdays, leaves weekends untouched", () => {
    const monday = [{ open: "09:00", close: "17:00" }];
    const hours = DEFAULT_OPENING_HOURS.map((d, i) => (i === 1 ? monday : d)) as WeeklyHours;
    const copy = copyDayHours(hours, 1, [2, 3, 4, 5]);
    expect(copy[1]).toEqual(monday);
    expect(copy[2]).toEqual(monday);
    expect(copy[3]).toEqual(monday);
    expect(copy[4]).toEqual(monday);
    expect(copy[5]).toEqual(monday);
    // Weekends unchanged
    expect(copy[0]).toEqual(hours[0]);
    expect(copy[6]).toEqual(hours[6]);
  });

  it("copyDayHours with a closed day closes the targets", () => {
    const closed: never[] = [];
    const hours = DEFAULT_OPENING_HOURS.map(() => closed) as WeeklyHours;
    const copy = copyDayHours(hours, 1, [2, 3]);
    expect(copy[1]).toEqual([]);
    expect(copy[2]).toEqual([]);
    expect(copy[3]).toEqual([]);
    // Others unchanged
    expect(copy[0]).toEqual([]);
    expect(copy[4]).toEqual([]);
  });

  it("copyDayHours does not mutate the input", () => {
    const original = DEFAULT_OPENING_HOURS.slice() as WeeklyHours;
    const originalJson = JSON.stringify(original);
    copyDayHours(original, 1, [2, 3, 4, 5]);
    expect(JSON.stringify(original)).toBe(originalJson);
  });

  it("copyDayHours result still validates", () => {
    const monday = [{ open: "09:00", close: "17:00" }];
    const hours = DEFAULT_OPENING_HOURS.map((d, i) => (i === 1 ? monday : d)) as WeeklyHours;
    const copy = copyDayHours(hours, 1, WEEKDAY_SET);
    expect(validateOpeningHours(copy)).toBeNull();
  });

  it("sub-divisions inherit the nearest parent's hours", () => {
    const h = effectiveHours("res_halfA" as Id<"resource">, RESOURCES, PROFILES);
    expect(h.from).toBe("res_venue");
    expect(h.hours[5]).toEqual([{ open: "14:00", close: "22:00" }]);
  });

  it("checks a booking fits one open period", () => {
    const hours = DEFAULT_OPENING_HOURS;
    expect(
      isOpenDuring(hours, at("2026-10-06T10:00"), at("2026-10-06T12:00"), TZ, localDateOfForTest),
    ).toBe(true);
    expect(
      isOpenDuring(hours, at("2026-10-06T21:00"), at("2026-10-06T23:00"), TZ, localDateOfForTest),
    ).toBe(false);
    const late = hours.map(() => [
      { open: "20:00", close: "24:00" },
      { open: "00:00", close: "02:00" },
    ]);
    expect(
      isOpenDuring(late, at("2026-10-06T23:00"), at("2026-10-07T01:00"), TZ, localDateOfForTest),
    ).toBe(true);
  });
});

describe("pricing", () => {
  it("splits peak and off-peak minutes, integer minor units", () => {
    // Tue 16:00–18:30: 60 off-peak + 90 peak
    const q = quoteFacility(PRICING, at("2026-10-06T16:00"), at("2026-10-06T18:30"), TZ);
    expect(q.lines).toEqual([
      { band: "off_peak", minutes: 60, hourlyMinor: 30_000, amountMinor: 30_000 },
      { band: "peak", minutes: 90, hourlyMinor: 45_000, amountMinor: 67_500 },
    ]);
    expect(q.totalMinor).toBe(97_500);
    expect(Number.isInteger(q.totalMinor)).toBe(true);
  });

  it("has no peak on the weekend window days it doesn't list", () => {
    // Sat 18:00–19:00 is off-peak
    const q = quoteFacility(PRICING, at("2026-10-10T18:00"), at("2026-10-10T19:00"), TZ);
    expect(q.lines.map((l) => l.band)).toEqual(["off_peak"]);
  });

  it("rejects bad pricing", () => {
    expect(validatePricing(PRICING)).toBeNull();
    expect(validatePricing({ ...PRICING, currency: "aed" })).toMatch(/Currency/);
    expect(validatePricing({ ...PRICING, hourlyMinor: 10.5 })).toMatch(/whole/);
    expect(validatePricing({ ...PRICING, peak: [] })).toMatch(/peak window/);
    expect(validatePricing({ ...PRICING, peakHourlyMinor: null })).toMatch(/peak rate/);
  });

  it("public booking needs a price", () => {
    expect(
      validateProfile({
        ...profile("res_x"),
        publicBooking: { ...DEFAULT_PUBLIC_RULES, enabled: true },
      }),
    ).toMatch(/price/);
  });
});

describe("sub-divisions", () => {
  it("splits a pitch into named halves with the parent's capacity shared out", () => {
    expect(suggestSubdivisionNames("pitch", 2)).toEqual(["Half A", "Half B"]);
    expect(suggestSubdivisionNames("pool", 3)).toEqual(["Lane 1", "Lane 2", "Lane 3"]);
    const plan = planSubdivision(
      pitch,
      { kind: "pitch", names: ["North", "South"], capacityEach: null },
      RESOURCES,
    );
    expect(plan.ok && plan.parts.map((p) => [p.name, p.parentId, p.capacity])).toEqual([
      ["North", "res_pitch", 12],
      ["South", "res_pitch", 12],
    ]);
  });

  it("refuses duplicate names, lanes and single parts", () => {
    expect(
      planSubdivision(
        pitch,
        { kind: "pitch", names: ["halfA", "C"], capacityEach: null },
        RESOURCES,
      ),
    ).toEqual({
      ok: false,
      reason: '"halfA" already exists here',
    });
    expect(
      planSubdivision(pitch, { kind: "pitch", names: ["Only"], capacityEach: null }, RESOURCES).ok,
    ).toBe(false);
    expect(
      planSubdivision(
        res("res_l", "lane"),
        { kind: "lane", names: ["a", "b"], capacityEach: null },
        RESOURCES,
      ).ok,
    ).toBe(false);
  });
});

describe("checkBooking — the scheduling conflict engine", () => {
  const draft = (resourceId: string, start: string, end: string, headcount = 10) => ({
    resourceId: resourceId as Id<"resource">,
    start: at(start),
    end: at(end),
    headcount,
    title: "Hire",
  });

  it("a free, open slot has no issues", () => {
    expect(checkBooking(draft("res_pitch", "2026-10-06T10:00", "2026-10-06T11:00"), ctx())).toEqual(
      [],
    );
  });

  it("a training session on the whole pitch blocks either half (parent books children)", () => {
    const c = ctx({
      sessions: [session("evt_1", ["res_pitch"], "2026-10-06T17:00", "2026-10-06T18:30")],
    });
    const issues = checkBooking(draft("res_halfA", "2026-10-06T18:00", "2026-10-06T19:00"), c);
    expect(issues[0]).toMatchObject({
      kind: "venue_double_booked",
      severity: "block",
      withId: "evt_1",
    });
  });

  it("the two halves can be hired at the same time", () => {
    const c = ctx({
      bookings: [booking("fbk_1", "res_halfA", "2026-10-06T18:00", "2026-10-06T19:00")],
    });
    expect(checkBooking(draft("res_halfB", "2026-10-06T18:00", "2026-10-06T19:00"), c)).toEqual([]);
    expect(
      checkBooking(draft("res_pitch", "2026-10-06T18:30", "2026-10-06T19:30"), c)[0]?.kind,
    ).toBe("venue_double_booked");
  });

  it("cancelled bookings don't clash", () => {
    const c = ctx({
      bookings: [
        booking("fbk_1", "res_pitch", "2026-10-06T18:00", "2026-10-06T19:00", {
          status: "cancelled",
        }),
      ],
    });
    expect(checkBooking(draft("res_pitch", "2026-10-06T18:00", "2026-10-06T19:00"), c)).toEqual([]);
  });

  it("a shared pool fills up by headcount across sessions and bookings", () => {
    const c = ctx({
      sessions: [session("evt_2", ["res_pool"], "2026-10-06T10:00", "2026-10-06T11:00")],
    });
    expect(checkBooking(draft("res_pool", "2026-10-06T10:00", "2026-10-06T11:00", 10), c)).toEqual(
      [],
    );
    expect(
      checkBooking(draft("res_pool", "2026-10-06T10:00", "2026-10-06T11:00", 20), c)[0]?.kind,
    ).toBe("capacity");
  });

  it("outside opening hours, blackouts and maintenance block", () => {
    // Friday opens at 14:00
    expect(
      checkBooking(draft("res_pitch", "2026-10-09T10:00", "2026-10-09T11:00"), ctx())[0]?.kind,
    ).toBe("closed_hours");
    const maintenance: FacilityBlock = {
      id: "fbl_m" as Id<"facilityBlock">,
      resourceId: "res_halfB" as Id<"resource">,
      kind: "maintenance",
      reason: "Re-lining",
      start: at("2026-10-06T09:00"),
      end: at("2026-10-06T12:00"),
      createdByUserId: "usr_reem" as Id<"user">,
      createdAt: NOW.toISOString(),
    };
    // maintenance on a half stops the whole pitch being hired, but not the other half
    const withBlock = ctx({ blocks: [maintenance] });
    expect(
      checkBooking(draft("res_pitch", "2026-10-06T10:00", "2026-10-06T11:00"), withBlock)[0],
    ).toMatchObject({
      kind: "blocked",
      withId: "fbl_m",
    });
    expect(
      checkBooking(draft("res_halfA", "2026-10-06T10:00", "2026-10-06T11:00"), withBlock),
    ).toEqual([]);

    const span = blackoutSpan("2026-10-07", "2026-10-07", TZ);
    const blackout = {
      ...maintenance,
      id: "fbl_b" as Id<"facilityBlock">,
      resourceId: "res_venue" as Id<"resource">,
      kind: "blackout" as const,
      reason: "National day",
      ...span,
    };
    expect(
      checkBooking(
        draft("res_halfA", "2026-10-07T10:00", "2026-10-07T11:00"),
        ctx({ blocks: [blackout] }),
      )[0]?.kind,
    ).toBe("blocked");
  });

  it("the past, bad times and headcount are refused", () => {
    expect(
      checkBooking(draft("res_pitch", "2026-10-06T11:00", "2026-10-06T10:00"), ctx())[0]?.kind,
    ).toBe("invalid_time");
    expect(
      checkBooking(draft("res_pitch", "2026-10-01T10:00", "2026-10-01T11:00"), ctx())[0]?.kind,
    ).toBe("in_the_past");
    expect(
      checkBooking(draft("res_pitch", "2026-10-06T10:00", "2026-10-06T11:00", 0), ctx())[0]?.kind,
    ).toBe("headcount");
  });

  it("public bookings follow the space's rules", () => {
    const pub = ctx({ publicBooking: true });
    expect(checkBooking(draft("res_pitch", "2026-10-06T10:00", "2026-10-06T11:00"), pub)).toEqual(
      [],
    );
    expect(
      checkBooking(draft("res_pitch", "2026-10-06T10:10", "2026-10-06T11:10"), pub)[0]?.kind,
    ).toBe("public_rules");
    expect(
      checkBooking(draft("res_pitch", "2026-10-06T10:00", "2026-10-06T14:00"), pub)[0]?.message,
    ).toMatch(/between/);
    expect(
      checkBooking(draft("res_pitch", "2026-11-30T10:00", "2026-11-30T11:00"), pub)[0]?.message,
    ).toMatch(/days ahead/);
    // the pool isn't open to the public
    expect(
      checkBooking(draft("res_pool", "2026-10-06T10:00", "2026-10-06T11:00"), pub)[0]?.message,
    ).toMatch(/can't be booked/);
  });

  it("sessions see bookings and blocks through facilityScheduleSlots", () => {
    const x = facilityScheduleSlots(
      [booking("fbk_9", "res_pool", "2026-10-06T10:00", "2026-10-06T11:00", { headcount: 5 })],
      [],
    );
    expect(x.slots[0]).toMatchObject({
      id: "fbk_9",
      resourceIds: ["res_pool"],
      title: "Hire — Birthday party",
    });
    expect(Object.values(x.rosters)[0]).toHaveLength(5);
  });

  it("lists free start times for the app's slot picker", () => {
    const c = ctx({
      sessions: [session("evt_1", ["res_pitch"], "2026-10-06T17:00", "2026-10-06T18:30")],
    });
    const starts = freeStarts(
      "res_pitch" as Id<"resource">,
      at("2026-10-06T15:00"),
      at("2026-10-06T20:00"),
      60,
      c,
    );
    expect(starts).toEqual([
      at("2026-10-06T15:00"),
      at("2026-10-06T15:30"),
      at("2026-10-06T16:00"),
      at("2026-10-06T18:30"),
      at("2026-10-06T19:00"),
    ]);
  });

  it("families may cancel until the cut-off", () => {
    const b = booking("fbk_1", "res_pitch", "2026-10-06T10:00", "2026-10-06T11:00");
    expect(familyMayCancel(b, { cancelHours: 24 }, NOW)).toBe(true);
    expect(familyMayCancel(b, { cancelHours: 48 }, NOW)).toBe(false);
  });
});

describe("utilisation", () => {
  it("unions use, subtracts blocks, and counts a half as using the whole", () => {
    const day = "2026-10-06"; // Tue, open 06:00–22:00 = 960 min
    const rows = utilisationReport({
      resources: RESOURCES,
      profiles: PROFILES,
      blocks: [
        {
          id: "fbl_1" as Id<"facilityBlock">,
          resourceId: "res_pitch" as Id<"resource">,
          kind: "maintenance",
          reason: "Mowing",
          start: at(`${day}T06:00`),
          end: at(`${day}T08:00`),
          createdByUserId: "usr_reem" as Id<"user">,
          createdAt: NOW.toISOString(),
        },
      ],
      bookings: [
        booking("fbk_1", "res_halfA", `${day}T18:00`, `${day}T19:00`, {
          quote: { currency: "AED", lines: [], minutes: 60, totalMinor: 22_500 },
        }),
        booking("fbk_2", "res_pitch", `${day}T20:00`, `${day}T21:00`, {
          kind: "hold",
          status: "held",
        }),
      ],
      sessions: [
        session("evt_1", ["res_pitch"], `${day}T17:00`, `${day}T18:30`),
        session("evt_c", ["res_pitch"], `${day}T10:00`, `${day}T11:00`),
      ].map((s, i) => (i === 1 ? { ...s, status: "cancelled" as const } : s)),
      from: day,
      to: day,
      timeZone: TZ,
    });
    const p = rows.find((r) => r.resourceId === "res_pitch")!;
    expect(p.availableMinutes).toBe(960 - 120);
    expect(p.blockedMinutes).toBe(120);
    expect(p.sessionMinutes).toBe(90);
    expect(p.hireMinutes).toBe(60);
    expect(p.holdMinutes).toBe(60);
    expect(p.usedMinutes).toBe(90 + 30 + 60); // 17:00–19:00 union + 20:00–21:00
    expect(p.utilisation).toBeCloseTo(180 / 840);
    expect(p.peakUtilisation).toBeCloseTo(180 / 240);
    expect(p.hireRevenueMinor).toBe(0); // the hire was on the half, not the whole
    const a = rows.find((r) => r.resourceId === "res_halfA")!;
    expect(a.hireRevenueMinor).toBe(22_500);
    expect(rows.some((r) => r.kind === "coach")).toBe(false);
  });

  it("span subtraction splits around a hole", () => {
    expect(subtractSpans([[0, 10]], [[3, 5]])).toEqual([
      [0, 3],
      [5, 10],
    ]);
  });
});
