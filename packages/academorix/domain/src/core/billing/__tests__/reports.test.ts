import { describe, expect, it } from "vitest";

import type { Invoice } from "../billing";
import type { LedgerTransaction } from "#core/commerce/ledger";
import type { AttendanceStatus, RsvpStatus } from "#core/scheduling/schedule";
import {
  ageingBucket,
  arrearsAgeing,
  attendanceStreaks,
  attendanceTrend,
  checkReportSchedule,
  coachUtilisation,
  describeSchedule,
  dropoutRisk,
  dropoutRiskList,
  enrollmentFunnel,
  funnelReach,
  groupAttendance,
  monthsBetween,
  nextReportRun,
  reportCsv,
  reportRange,
  reportWeekStart,
  retentionReport,
  revenueSeries,
  summariseAttendance,
  venueOccupancy,
  type AttendanceFact,
} from "#core/reports/index";

const NOW = new Date("2026-09-28T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

let seq = 0;
function fact(
  status: AttendanceStatus,
  opts: {
    daysAgo?: number;
    rsvp?: RsvpStatus | null;
    athlete?: string;
    team?: string;
    coaches?: string[];
  } = {},
): AttendanceFact {
  seq++;
  const athlete = opts.athlete ?? "ath_a";
  const team = opts.team ?? "tea_1";
  return {
    eventId: `evt_${seq}`,
    startsAt: daysAgo(opts.daysAgo ?? 1),
    team: { id: team, name: team === "tea_1" ? "U10" : "U12" },
    branch: { id: "scp_d", name: "Downtown" },
    sportKey: "football",
    coaches: (opts.coaches ?? ["stf_omar"]).map((id) => ({ id, name: id })),
    athlete: { id: athlete, name: athlete === "ath_a" ? "Adam" : "Bea" },
    rsvp: opts.rsvp === undefined ? "confirmed" : opts.rsvp,
    status,
  };
}

describe("attendance summary", () => {
  it("counts late as attended and excludes excused from the rate", () => {
    const s = summariseAttendance([
      fact("present"),
      fact("late"),
      fact("absent"),
      fact("excused", { rsvp: "declined" }),
    ]);
    expect(s.marks).toBe(4);
    expect(s.rate).toBeCloseTo(2 / 3);
    expect(s.lateRate).toBe(0.5);
    expect(s.excused).toBe(1);
  });

  it("separates no-shows, kept RSVPs and walk-ins", () => {
    const s = summariseAttendance([
      fact("present"),
      fact("absent"),
      fact("absent", { rsvp: "pending" }),
      fact("present", { rsvp: null }),
    ]);
    expect(s.rsvpConfirmed).toBe(2);
    expect(s.rsvpKept).toBe(1);
    expect(s.noShows).toBe(1);
    expect(s.noShowRate).toBe(0.5);
    expect(s.rsvpAccuracy).toBe(0.5);
    expect(s.walkIns).toBe(1);
  });

  it("has no rate when nothing countable was recorded", () => {
    expect(summariseAttendance([]).rate).toBeNull();
    expect(summariseAttendance([fact("excused")]).rate).toBeNull();
  });

  it("groups by coach, counting a register once per coach, lowest rate first", () => {
    const rows = groupAttendance(
      [fact("present", { coaches: ["stf_a", "stf_b"] }), fact("absent", { coaches: ["stf_b"] })],
      "coach",
    );
    expect(rows.map((r) => [r.key, r.summary.marks, r.summary.rate])).toEqual([
      ["stf_b", 2, 0.5],
      ["stf_a", 1, 1],
    ]);
  });

  it("weekly trend has a point for every week, null when empty", () => {
    expect(reportWeekStart("2026-09-27T10:00:00Z")).toBe("2026-09-21"); // Sunday → Monday before
    const t = attendanceTrend([fact("present", { daysAgo: 1 }), fact("absent", { daysAgo: 1 })], {
      from: "2026-09-07",
      to: "2026-09-28",
    });
    expect(t.map((p) => p.weekStart)).toEqual([
      "2026-09-07",
      "2026-09-14",
      "2026-09-21",
      "2026-09-28",
    ]);
    expect(t[2]).toEqual({ weekStart: "2026-09-21", rate: 0.5, marks: 2 });
    expect(t[0]!.rate).toBeNull();
  });
});

describe("streaks", () => {
  it("counts current, longest and missed-in-a-row; excused is neutral", () => {
    const xs = [
      fact("present", { daysAgo: 10 }),
      fact("present", { daysAgo: 9 }),
      fact("present", { daysAgo: 8 }),
      fact("absent", { daysAgo: 7 }),
      fact("present", { daysAgo: 6 }),
      fact("excused", { daysAgo: 5 }),
      fact("late", { daysAgo: 4 }),
    ];
    expect(attendanceStreaks(xs)).toEqual({ current: 2, longest: 3, missedInARow: 0 });
    expect(
      attendanceStreaks([...xs, fact("absent", { daysAgo: 2 }), fact("absent", { daysAgo: 1 })])
        .missedInARow,
    ).toBe(2);
  });
});

describe("drop-out risk", () => {
  it("explains a falling rate in plain words", () => {
    const prior = [35, 38, 42, 45, 49, 52].map((d) => fact("present", { daysAgo: d }));
    const recent = [
      fact("present", { daysAgo: 25 }),
      fact("absent", { daysAgo: 18 }),
      fact("present", { daysAgo: 11 }),
    ];
    const r = dropoutRisk([...prior, ...recent], NOW)!;
    expect(r.reasons[0]!.signal).toBe("rate_drop");
    expect(r.reasons[0]!.text).toBe("Attendance fell 33% in 4 weeks (100% → 67%)");
    expect(r.level).toBe("medium");
  });

  it("flags a run of misses and no-shows as high", () => {
    const xs = [
      ...[35, 42, 49].map((d) => fact("present", { daysAgo: d })),
      ...[20, 13, 6].map((d) => fact("absent", { daysAgo: d })),
    ];
    const r = dropoutRisk(xs, NOW)!;
    expect(r.level).toBe("high");
    expect(r.reasons.map((x) => x.signal)).toEqual(["rate_drop", "missed_in_a_row", "no_shows"]);
    expect(r.reasons[1]!.text).toBe("Missed the last 3 sessions");
    expect(r.lastAttendedAt).toBe(daysAgo(35));
  });

  it("stays quiet for a steady attender", () => {
    expect(
      dropoutRisk(
        [1, 8, 15, 22, 29, 36].map((d) => fact("present", { daysAgo: d })),
        NOW,
      ),
    ).toBeNull();
  });

  it("lists flagged athletes, highest score first", () => {
    const steady = [3, 10, 17].map((d) => fact("present", { daysAgo: d, athlete: "ath_b" }));
    const slipping = [2, 9, 16, 23, 30].map((d) =>
      fact("absent", { daysAgo: d, rsvp: "declined" }),
    );
    const list = dropoutRiskList([...steady, ...slipping], NOW);
    expect(list.map((r) => r.athlete.id)).toEqual(["ath_a"]);
    expect(list[0]!.reasons.some((r) => r.signal === "declines")).toBe(true);
  });
});

describe("money reports", () => {
  const tx = (at: string, kind: LedgerTransaction["kind"], amount: number): LedgerTransaction => ({
    id: `ltx_${at}_${kind}` as LedgerTransaction["id"],
    at,
    kind,
    memo: "",
    entries: [
      {
        account: "receivable:usr_1",
        amountMinor: kind === "invoice_issued" ? amount : -amount,
        currency: "AED",
      },
      {
        account: kind === "invoice_issued" ? "revenue" : "cash",
        amountMinor: kind === "invoice_issued" ? -amount : amount,
        currency: "AED",
      },
    ],
    ref: null,
    allocations: [],
    actorUserId: null,
  });

  it("months between two dates, across a year end", () => {
    expect(monthsBetween("2025-11-15", "2026-02-01")).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  it("invoiced vs collected per month from receivable movements", () => {
    const s = revenueSeries(
      [
        tx("2026-08-02T10:00:00Z", "invoice_issued", 45000),
        tx("2026-08-10T10:00:00Z", "card_payment", 30000),
        tx("2026-09-01T10:00:00Z", "desk_payment", 15000),
        tx("2026-09-03T10:00:00Z", "invoice_issued", 50000),
        tx("2026-06-01T10:00:00Z", "invoice_issued", 99999), // out of range
      ],
      { from: "2026-08-01", to: "2026-09-30" },
      "AED",
    );
    expect(s.months).toEqual([
      { month: "2026-08", invoicedMinor: 45000, collectedMinor: 30000 },
      { month: "2026-09", invoicedMinor: 50000, collectedMinor: 15000 },
    ]);
    expect(s.collectionRate).toBeCloseTo(45000 / 95000);
  });

  const inv = (id: string, dueOn: string, status: Invoice["status"], due: number): Invoice => ({
    id: `inv_${id}` as Invoice["id"],
    number: id,
    membershipId: null,
    athleteId: "ath_a",
    payerUserId: "usr_1",
    status,
    issuedOn: dueOn,
    dueOn,
    lines: [],
    subtotal: { amountMinor: due, currency: "AED" },
    discount: { amountMinor: 0, currency: "AED" },
    tax: { amountMinor: 0, currency: "AED" },
    total: { amountMinor: due, currency: "AED" },
    amountDue: { amountMinor: due, currency: "AED" },
    paidOn: null,
  });

  it("buckets overdue balances by days late", () => {
    expect([1, 30, 31, 60, 61, 90, 91, 400].map(ageingBucket)).toEqual([
      "0_30",
      "0_30",
      "31_60",
      "31_60",
      "61_90",
      "61_90",
      "90_plus",
      "90_plus",
    ]);
    const a = arrearsAgeing(
      [
        inv("A", "2026-09-20", "overdue", 100), // 8 days
        inv("B", "2026-07-20", "partially_paid", 200), // 70 days
        inv("C", "2026-10-05", "issued", 300), // not yet due
        inv("D", "2026-01-01", "paid", 0),
        inv("E", "2026-05-01", "void", 999),
      ],
      "2026-09-28",
      "AED",
    );
    expect(a.buckets.map((b) => [b.id, b.amountMinor, b.count])).toEqual([
      ["0_30", 100, 1],
      ["31_60", 0, 0],
      ["61_90", 200, 1],
      ["90_plus", 0, 0],
    ]);
    expect(a.totalMinor).toBe(300);
    expect(a.notYetDueMinor).toBe(300);
    expect(a.lines.map((l) => l.number)).toEqual(["B", "A"]);
  });
});

describe("retention", () => {
  it("cohorts by joining month; transfers are not churn", () => {
    const r = retentionReport(
      [
        { athleteId: "ath_1", startedOn: "2026-01-10", endedOn: null, endReason: null },
        { athleteId: "ath_2", startedOn: "2026-01-12", endedOn: "2026-08-15", endReason: "left" },
        {
          athleteId: "ath_3",
          startedOn: "2026-07-03",
          endedOn: "2026-08-10",
          endReason: "transfer",
        },
        { athleteId: "ath_3", startedOn: "2026-08-10", endedOn: null, endReason: null },
        { athleteId: "ath_4", startedOn: "2026-08-20", endedOn: null, endReason: null },
      ],
      { from: "2026-07-01", to: "2026-09-28" },
    );
    expect(r.months).toEqual(["2026-07", "2026-08", "2026-09"]);
    expect(r.cohorts.map((c) => [c.cohort, c.size, c.retained])).toEqual([
      ["earlier", 2, [1, 0.5, 0.5]],
      ["2026-07", 1, [1, 1, 1]],
      ["2026-08", 1, [1, 1]],
    ]);
    const aug = r.churn.find((c) => c.month === "2026-08")!;
    expect(aug).toEqual({
      month: "2026-08",
      activeAtStart: 3,
      joined: 1,
      left: 1,
      churnRate: 1 / 3,
    });
    expect(r.retainedOverRange).toBe(0.5);
  });
});

describe("retention rollover", () => {
  it("a season end followed by re-enrolment is not churn", () => {
    const r = retentionReport(
      [
        {
          athleteId: "ath_1",
          startedOn: "2025-09-01",
          endedOn: "2026-06-20",
          endReason: "season_end",
        },
        { athleteId: "ath_1", startedOn: "2026-08-25", endedOn: null, endReason: null },
        {
          athleteId: "ath_2",
          startedOn: "2025-09-01",
          endedOn: "2026-06-20",
          endReason: "season_end",
        },
      ],
      { from: "2026-06-01", to: "2026-09-28" },
    );
    expect(r.churn.find((c) => c.month === "2026-06")!.left).toBe(1);
  });
});

describe("capacity", () => {
  it("coach utilisation = delivered / weekly capacity × weeks", () => {
    const rows = coachUtilisation(
      [
        { id: "stf_a", name: "Omar", title: "head_coach" },
        { id: "stf_b", name: "Lina", title: "coach", weeklyCapacity: 2 },
      ],
      [
        { coachIds: ["stf_a", "stf_b"], outcome: "delivered", minutes: 90 },
        { coachIds: ["stf_b"], outcome: "delivered", minutes: 60 },
        { coachIds: ["stf_b"], outcome: "cancelled", minutes: 60 },
      ],
      2,
    );
    expect(
      rows.map((r) => [r.coachId, r.delivered, r.cancelled, r.capacity, r.utilisation]),
    ).toEqual([
      ["stf_b", 2, 1, 4, 0.5],
      ["stf_a", 1, 0, 24, 1 / 24],
    ]);
  });

  it("venue occupancy = attendees / squad capacity", () => {
    const rows = venueOccupancy([
      { venue: "Pool", capacity: 20, attendees: 18, rostered: 20 },
      { venue: "Pool", capacity: 20, attendees: 14, rostered: 20 },
      { venue: "Pitch", capacity: 18, attendees: 9, rostered: 12 },
    ]);
    expect(rows.map((r) => [r.venue, r.sessions, r.occupancy, r.avgAttendees])).toEqual([
      ["Pool", 2, 0.8, 16],
      ["Pitch", 1, 0.5, 9],
    ]);
    expect(rows[1]!.rosterFill).toBeCloseTo(12 / 18);
  });
});

describe("enrollment funnel", () => {
  const lead = (stage: string, extra: Record<string, unknown> = {}) =>
    ({
      stage,
      trialBookingId: null,
      registrationId: null,
      lostReason: null,
      ...extra,
    }) as Parameters<typeof funnelReach>[0];

  it("infers how far a lost lead got", () => {
    expect(funnelReach(lead("lost", { lostReason: "no_response" }))).toBe(0);
    expect(funnelReach(lead("lost", { lostReason: "price" }))).toBe(1);
    expect(funnelReach(lead("lost", { trialBookingId: "trb_1" }))).toBe(2);
    expect(funnelReach(lead("won"))).toBe(5);
  });

  it("counts reach per step and step conversion", () => {
    const f = enrollmentFunnel([
      lead("new"),
      lead("contacted"),
      lead("trial_done"),
      lead("won"),
      lead("lost", { lostReason: "price" }),
    ]);
    expect(f.steps.map((s) => s.reached)).toEqual([5, 4, 2, 2, 1, 1]);
    expect(f.steps[1]!.conversion).toBe(0.8);
    expect(f.overall).toBe(0.2);
    expect([f.open, f.lost]).toEqual([3, 1]);
  });
});

describe("catalog", () => {
  it("resolves periods to concrete ranges", () => {
    expect(reportRange({ period: "4w" }, NOW)).toEqual({ from: "2026-09-01", to: "2026-09-28" });
    expect(reportRange({ period: "last_month" }, NOW)).toEqual({
      from: "2026-08-01",
      to: "2026-08-31",
    });
    expect(reportRange({ period: "ytd" }, NOW)).toEqual({ from: "2026-01-01", to: "2026-09-28" });
    expect(reportRange({ period: "custom", from: "2026-09-10", to: "2026-09-01" }, NOW)).toEqual({
      from: "2026-09-01",
      to: "2026-09-10",
    });
  });

  it("CSV: headers carry units, money in major units, formulas neutralised", () => {
    const csv = reportCsv({
      currency: "AED",
      columns: [
        { key: "n", label: "Name", kind: "text" },
        { key: "r", label: "Rate", kind: "percent" },
        { key: "m", label: "Owed", kind: "money" },
      ],
      rows: [
        ['=HYPERLINK("x")', 0.8765, 123450],
        ["Smith, J", null, 0],
      ],
    });
    expect(csv).toBe(
      'Name,Rate (%),Owed (AED)\r\n"\'=HYPERLINK(""x"")",87.7,1234.50\r\n"Smith, J",,0.00\r\n',
    );
  });

  it("validates schedules", () => {
    const ok = {
      cadence: "weekly" as const,
      weekday: 1,
      dayOfMonth: 1,
      hour: 7,
      recipientUserIds: ["usr_a" as const],
    };
    expect(checkReportSchedule(ok)).toBeNull();
    expect(checkReportSchedule({ ...ok, recipientUserIds: [] })).toBe("Add at least one recipient");
    expect(checkReportSchedule({ ...ok, cadence: "monthly", dayOfMonth: 31 })).toBe(
      "Pick a day between 1 and 28",
    );
    expect(checkReportSchedule({ ...ok, recipientUserIds: ["usr_a", "usr_a"] })).toBe(
      "A recipient is listed twice",
    );
  });

  it("next run honours the academy time zone", () => {
    // Monday 07:00 in Dubai (UTC+4) = 03:00Z. NOW is Monday 12:00Z → next is the following Monday.
    const weekly = {
      cadence: "weekly" as const,
      weekday: 1,
      dayOfMonth: 1,
      hour: 7,
      timeZone: "Asia/Dubai",
    };
    expect(nextReportRun(weekly, NOW).toISOString()).toBe("2026-10-05T03:00:00.000Z");
    expect(nextReportRun(weekly, new Date("2026-09-28T02:00:00Z")).toISOString()).toBe(
      "2026-09-28T03:00:00.000Z",
    );
    const monthly = { ...weekly, cadence: "monthly" as const, dayOfMonth: 1 };
    expect(nextReportRun(monthly, NOW).toISOString()).toBe("2026-10-01T03:00:00.000Z");
    expect(describeSchedule(monthly)).toBe("Monthly on the 1st at 07:00");
    expect(describeSchedule(weekly)).toBe("Every Monday at 07:00");
  });
});
