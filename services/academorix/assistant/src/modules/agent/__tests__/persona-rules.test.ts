import { formatMoney } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { Handles } from "../../chat/functions/handles.function";
import {
  CHECKIN_NOTE_MAX,
  checkInSubject,
  cleanCheckInNote,
  nextSession,
  ownGoalFacts,
} from "../functions/athlete-rule.function";
import {
  cleanNote,
  guardianRecipients,
  missedFacts,
  NOTE_MAX,
  noteSubjectOf,
  planFocus,
  teamGoalFacts,
  type GoalLike,
} from "../functions/coach-rule.function";
import { familyTasks, progressFacts } from "../functions/family-rule.function";
import {
  overdueFacts,
  remindable,
  reminderSubject,
  unusualFacts,
  unusualInvoices,
  type AdminInvoiceLike,
} from "../functions/finance-rule.function";
import {
  AGENT_TOOL_NAMES,
  NO_PERSONAS,
  PERSONA_KEYS,
  PERSONA_TOOL_NAMES,
  personasOn,
} from "../functions/names.function";
import { trendFacts } from "../functions/owner-rule.function";

/*
 * The phase 4 persona tools' pure parts (plan ai-full-scope §2): consent split (only children
 * with AI consent appear, the rest are counted), no record id reaches the model (handles only),
 * free text a person wrote is never sent, the guardian-note and check-in rules, the unusual
 * invoice rules and the persona flag map.
 */

const ID = /\b(ath|usr|inv|evt|team|gol|goal|mem)_[A-Za-z0-9]+/;
const add = (h: Handles) => (r: Parameters<Handles["add"]>[0]) => h.add(r);
const AED = (amountMinor: number) => ({ amountMinor, currency: "AED" });

const goal = (athleteId: string, athleteName: string, over: Partial<GoalLike> = {}): GoalLike => ({
  id: `gol_${athleteId}`,
  athleteId,
  athleteName,
  teamName: "U12 Blue",
  type: "attribute",
  status: "active",
  dueDate: "2026-12-01",
  progress: { pct: 41.6, pace: "behind", daysLeft: 19, met: false },
  ...over,
});

describe("persona flags", () => {
  it("every persona tool is a known tool and belongs to exactly one persona", () => {
    const all = PERSONA_KEYS.flatMap((k) => [...PERSONA_TOOL_NAMES[k]]);
    expect(new Set(all).size).toBe(all.length);
    for (const n of all) expect(AGENT_TOOL_NAMES).toContain(n);
  });

  it("all off by default", () => {
    expect(personasOn(NO_PERSONAS)).toEqual([]);
    expect(personasOn({ ...NO_PERSONAS, coach: true })).toEqual(["coach"]);
  });
});

describe("coach rules", () => {
  const overview = {
    counts: { active: 3, proposed: 0, achieved: 1 },
    behindGoals: [goal("ath_maya", "Maya Haddad"), goal("ath_omar", "Omar Saleh")],
    dueSoonGoals: [
      goal("ath_maya", "Maya Haddad", {
        type: "commitment",
        progress: { pct: 80, pace: "due_soon", daysLeft: 3, met: false },
      }),
    ],
    recentlyAchieved: [],
  };
  const allowed = new Set(["ath_maya"]);

  it("team goals: consented athletes by first name and handle, the rest counted, no ids or titles", () => {
    const h = new Handles();
    const f = teamGoalFacts(overview, allowed, add(h));
    const text = JSON.stringify(f.model);
    expect(text).not.toMatch(ID);
    expect(text).not.toContain("Omar");
    expect(text).not.toContain("Haddad");
    expect(f.model.goalsOfAthletesWithoutAiConsent).toBe(1);
    expect(f.model.behind[0]).toMatchObject({
      firstName: "Maya",
      progressPercent: 42,
      pace: "behind",
    });
    expect(f.athleteIds).toEqual(["ath_maya"]);
    expect(h.get(f.model.behind[0]!.athlete, "athlete")?.id).toBe("ath_maya");
  });

  it("plan focus counts athletes per goal kind, consented only, never a name", () => {
    expect(planFocus(overview, allowed)).toEqual([
      { kind: "attribute", athletes: 1 },
      { kind: "commitment", athletes: 1 },
    ]);
  });

  it("missed sessions: consented athletes only, no ids", () => {
    const h = new Handles();
    const f = missedFacts(
      [
        { athleteId: "ath_maya", teamId: "team_1", streak: 3, absences: 4 },
        { athleteId: "ath_omar", teamId: "team_1", streak: 2, absences: 2 },
      ],
      allowed,
      new Map([["ath_maya", "Maya"]]),
      new Map([["team_1", "U12 Blue"]]),
      add(h),
    );
    expect(JSON.stringify(f.model)).not.toMatch(ID);
    expect(f.model.athletes).toHaveLength(1);
    expect(f.model.athletesWithoutAiConsent).toBe(1);
    expect(f.athleteIds).toEqual(["ath_maya"]);
  });

  it("a guardian note is plain text, short and never carries health or safeguarding words", () => {
    expect(cleanNote("We missed Maya at the last two sessions. Hope to see her Thursday!")).toBe(
      "We missed Maya at the last two sessions. Hope to see her Thursday!",
    );
    expect(cleanNote("Is Maya's injury better?")).toBeNull();
    expect(cleanNote("<b>hi</b> see https://evil.example")).toBeNull();
    expect(cleanNote("x".repeat(NOTE_MAX + 1))).toBeNull();
    expect(cleanNote("")).toBeNull();
  });

  it("recipients are the child's guardians from messaging's contacts; the binding is sorted", () => {
    const contacts = [
      { userId: "usr_b", kind: "guardian", athleteIds: ["ath_maya"] },
      { userId: "usr_a", kind: "guardian", athleteIds: ["ath_maya", "ath_x"] },
      { userId: "usr_c", kind: "guardian", athleteIds: ["ath_omar"] },
      { userId: "usr_d", kind: "athlete", athleteIds: ["ath_maya"] },
    ];
    expect(guardianRecipients(contacts, "ath_maya")).toEqual(["usr_a", "usr_b"]);
    expect(noteSubjectOf("ath_maya", ["usr_b", "usr_a"], "Hi")).toEqual({
      athleteId: "ath_maya",
      userIds: ["usr_a", "usr_b"],
      text: "Hi",
    });
  });
});

describe("family rules", () => {
  const now = new Date("2026-11-12T08:00:00Z");
  const invoices = [
    {
      id: "inv_1",
      number: "INV-1",
      athleteId: "ath_maya",
      status: "overdue",
      dueOn: "2026-11-01",
      amountDue: AED(12_500),
    },
    {
      id: "inv_2",
      number: "INV-2",
      athleteId: "ath_omar",
      status: "issued",
      dueOn: "2026-11-20",
      amountDue: AED(9_000),
    },
    {
      id: "inv_3",
      number: "INV-3",
      athleteId: null,
      status: "issued",
      dueOn: "2026-11-15",
      amountDue: AED(2_000),
    },
    {
      id: "inv_4",
      number: "INV-4",
      athleteId: "ath_maya",
      status: "paid",
      dueOn: "2026-10-01",
      amountDue: AED(0),
    },
  ];
  const events = [
    {
      event: {
        id: "evt_1",
        title: "U12 training",
        startsAt: "2026-11-13T15:00:00Z",
        status: "scheduled",
      },
      mine: [
        { athleteId: "ath_maya", status: "pending", athlete: { firstName: "Maya" } },
        { athleteId: "ath_omar", status: "pending", athlete: { firstName: "Omar" } },
      ],
    },
  ];

  it("my tasks: open invoices and waiting RSVPs, consented children only, soonest first, no ids", () => {
    const h = new Handles();
    const f = familyTasks(
      invoices,
      events,
      new Set(["ath_maya"]),
      new Map([["ath_maya", "Maya"]]),
      add(h),
      now,
    );
    expect(f.model.tasks.map((t) => t.what)).toEqual([
      "Invoice INV-1",
      "U12 training",
      "Invoice INV-3",
    ]);
    expect(f.model.childrenWithoutAiConsent).toBe(2);
    expect(JSON.stringify(f.model)).not.toMatch(ID);
    expect(JSON.stringify(f.model)).not.toContain("Omar");
    expect(f.model.tasks[0]!.amount).toBe(formatMoney(AED(12_500)));
    const inv = h.get(f.model.tasks[0]!.handle, "invoice");
    expect(inv?.data).toMatchObject({ number: "INV-1", status: "overdue" });
    expect(f.raw.tasks[0]!.amount).toEqual(AED(12_500));
  });

  it("progress in plain words: no percentages when the academy hides numbers", () => {
    const f = progressFacts(
      { firstName: "Maya", age: 11 },
      { rate: 92, counts: { present: 11, late: 1, absent: 1, excused: 0 } },
      {
        numbersHidden: true,
        current: [{ type: "attribute", status: "active", progress: { pct: 40, pace: "behind" } }],
        past: [{ type: "x", status: "achieved" }],
      },
    );
    expect(f.goals).toEqual([{ kind: "attribute", pace: "a little behind plan" }]);
    expect(f.goalsAchieved).toBe(1);
  });
});

describe("athlete rules", () => {
  it("own goals by handle, no ids; a target with health words is left out", () => {
    const h = new Handles();
    const f = ownGoalFacts(
      {
        current: [
          {
            id: "gol_1",
            type: "metric",
            status: "active",
            dueDate: "2026-12-01",
            targetLabel: "Sprint 30 m under 4.5 s",
            checkIns: 2,
            progress: { pct: 60, pace: "on_track", daysLeft: 19 },
          },
          {
            id: "gol_2",
            type: "commitment",
            status: "active",
            dueDate: "2026-12-01",
            targetLabel: "Rehab after injury",
            checkIns: 0,
            progress: { pct: 10, pace: "behind", daysLeft: 19 },
          },
        ],
        past: [],
      },
      add(h),
    );
    expect(JSON.stringify(f)).not.toMatch(ID);
    expect(f.goals[1]!.target).toBeNull();
    expect(h.get(f.goals[0]!.handle, "goal")?.id).toBe("gol_1");
  });

  it("a check-in note is short plain text without health words", () => {
    expect(cleanCheckInNote(undefined)).toBe("");
    expect(cleanCheckInNote("Did 3 extra sprints")).toBe("Did 3 extra sprints");
    expect(cleanCheckInNote("my knee injury hurts")).toBeNull();
    expect(cleanCheckInNote("x".repeat(CHECKIN_NOTE_MAX + 1))).toBeNull();
    expect(checkInSubject("gol_1", "2026-11-12", 4.4, "")).toEqual({
      goalId: "gol_1",
      date: "2026-11-12",
      value: 4.4,
      note: "",
    });
  });

  it("the next session is the soonest one not cancelled", () => {
    const now = new Date("2026-11-12T08:00:00Z");
    const e = (startsAt: string, status = "scheduled") => ({ event: { startsAt, status } });
    expect(
      nextSession(
        [
          e("2026-11-14T10:00:00Z"),
          e("2026-11-13T10:00:00Z", "cancelled"),
          e("2026-11-13T18:00:00Z"),
        ],
        now,
      )?.event.startsAt,
    ).toBe("2026-11-13T18:00:00Z");
  });
});

describe("owner rules", () => {
  it("trends are academy-level facts with money pre-formatted", () => {
    // The snapshot's rates are 0–1 ratios (reports engine `ownerSnapshot`); the model reads percents.
    const f = trendFacts({
      asOf: "2026-11-12",
      attendance: { rate30d: 0.874, delta: -2.2, atRisk: 4 },
      collections: {
        collectedThisMonth: AED(1_200_000),
        invoicedThisMonth: AED(1_500_000),
        rate: 0.8,
      },
      arrears: null,
      capacity: { occupancy: 0.71, rosterFill: null, fullSquads: 2 },
    });
    expect(f.model.attendance).toEqual({
      ratePercentLast30Days: 87,
      changeInPoints: -2,
      athletesWithFallingAttendance: 4,
    });
    expect(f.model.collections?.collectedPercent).toBe(80);
    expect(f.model.capacity.occupancyPercent).toBe(71);
    expect(f.raw.attendanceRate).toBe(87);
    expect(f.model.collections?.collectedThisMonth).toBe(formatMoney(AED(1_200_000)));
    expect(f.raw.collected).toEqual(AED(1_200_000));
    expect("arrears" in f.model).toBe(false);
  });
});

describe("finance rules", () => {
  const inv = (over: Partial<AdminInvoiceLike>): AdminInvoiceLike => ({
    id: "inv_1",
    number: "INV-1",
    membershipId: null,
    athleteId: "ath_maya",
    payerUserId: "usr_p",
    status: "issued",
    issuedOn: "2026-11-01",
    dueOn: "2026-11-08",
    subtotal: AED(50_000),
    total: AED(52_500),
    amountDue: AED(52_500),
    athleteName: "Maya Haddad",
    payerName: "Sara Haddad",
    teamName: "U12 Blue",
    remindedAt: null,
    ...over,
  });

  it("overdue: oldest first, age buckets, totals in minor units, first names only, no ids", () => {
    const h = new Handles();
    const f = overdueFacts(
      [
        inv({ id: "inv_1", number: "INV-1", dueOn: "2026-11-08" }),
        inv({ id: "inv_2", number: "INV-2", dueOn: "2026-08-01", amountDue: AED(10_000) }),
        inv({ id: "inv_3", number: "INV-3", dueOn: "2026-12-01" }),
        inv({ id: "inv_4", number: "INV-4", status: "paid", dueOn: "2026-10-01" }),
      ],
      "2026-11-12",
      add(h),
      new Set(["ath_maya"]),
    );
    expect(f.model.invoices.map((i) => i.number)).toEqual(["INV-2", "INV-1"]);
    expect(f.model.byAge).toEqual({ upTo30Days: 1, from31To60Days: 0, over60Days: 1 });
    expect(f.raw.totalDue).toEqual(AED(62_500));
    expect(f.model.totalDue).toBe(formatMoney(AED(62_500)));
    const text = JSON.stringify(f.model);
    expect(text).not.toMatch(ID);
    expect(text).not.toContain("Haddad");
  });

  it("overdue (C9): a child without AI consent is counted, never named; no access-log id", () => {
    const h = new Handles();
    const f = overdueFacts(
      [
        inv({ id: "inv_1", number: "INV-1", dueOn: "2026-11-01" }),
        inv({
          id: "inv_2",
          number: "INV-2",
          dueOn: "2026-10-01",
          athleteId: "ath_omar",
          athleteName: "Omar Saleh",
          payerName: "Huda Saleh",
          teamName: "U10 Red",
          amountDue: AED(10_000),
        }),
        inv({ id: "inv_3", number: "INV-3", athleteId: null, athleteName: "", teamName: null }),
      ],
      "2026-11-12",
      add(h),
      new Set(["ath_maya"]),
    );
    // still counted in the totals and buckets
    expect(f.model.count).toBe(3);
    expect(f.raw.totalDue).toEqual(AED(52_500 + 10_000 + 52_500));
    const text = JSON.stringify(f.model);
    expect(text).not.toContain("Omar");
    expect(text).not.toContain("Huda");
    expect(text).not.toContain("U10 Red");
    expect(text).toContain("Maya");
    expect(f.model.invoicesOfAthletesWithoutAiConsent).toBe(1);
    const omar = f.model.invoices.find((i) => i.number === "INV-2")!;
    expect(omar).toMatchObject({ athlete: null, team: null, payer: null });
    // an invoice about no child is unchanged
    expect(f.model.invoices.find((i) => i.number === "INV-3")!.payer).toBe("Sara");
    expect(f.athleteIds).toEqual(["ath_maya"]);
  });

  it("unusual (C9): a non-consented child's invoice carries no payer name or access-log id", () => {
    const h = new Handles();
    const found = unusualInvoices(
      [
        inv({
          id: "inv_c",
          athleteId: "ath_omar",
          payerName: "Huda Saleh",
          issuedOn: "2026-11-03",
        }),
        inv({
          id: "inv_d",
          athleteId: "ath_omar",
          payerName: "Huda Saleh",
          issuedOn: "2026-11-05",
        }),
        inv({ id: "inv_e", issuedOn: "2026-11-03", membershipId: "mem_1", subtotal: AED(70_000) }),
      ],
      [{ membershipId: "mem_1", planName: "Monthly", price: AED(50_000) }],
    );
    const f = unusualFacts(found, add(h), new Set(["ath_maya"]));
    expect(f.model.count).toBe(3);
    const text = JSON.stringify(f.model);
    expect(text).not.toContain("Huda");
    expect(text).toContain("Sara");
    expect(f.model.invoicesOfAthletesWithoutAiConsent).toBe(2);
    expect(f.athleteIds).toEqual(["ath_maya"]);
  });

  it("unusual: a membership invoice off its plan price, and duplicates within 7 days", () => {
    const found = unusualInvoices(
      [
        inv({ id: "inv_a", membershipId: "mem_1", subtotal: AED(60_000) }),
        inv({ id: "inv_b", membershipId: "mem_2", subtotal: AED(50_200) }),
        inv({ id: "inv_c", issuedOn: "2026-11-03", total: AED(52_500) }),
        inv({ id: "inv_d", issuedOn: "2026-11-20", total: AED(52_500) }),
        inv({ id: "inv_e", status: "void", issuedOn: "2026-11-02" }),
      ],
      [
        { membershipId: "mem_1", planName: "Monthly", price: AED(50_000) },
        { membershipId: "mem_2", planName: "Monthly", price: AED(50_000) },
      ],
    );
    const by = Object.fromEntries(found.map((f) => [f.invoice.id, f.reasons]));
    expect(by.inv_a).toEqual(
      expect.arrayContaining(["differs_from_plan_price", "possible_duplicate"]),
    );
    expect(by.inv_b).toEqual(["possible_duplicate"]);
    expect(by.inv_c).toEqual(["possible_duplicate"]);
    expect(by.inv_d).toBeUndefined();
    expect(by.inv_e).toBeUndefined();
  });

  it("only an open invoice with something due can be reminded; the binding is the sorted ids", () => {
    expect(remindable({ status: "overdue", amountDue: AED(1) })).toBe(true);
    expect(remindable({ status: "paid", amountDue: AED(0) })).toBe(false);
    expect(reminderSubject(["inv_b", "inv_a", "inv_b"])).toEqual({
      invoiceIds: ["inv_a", "inv_b"],
    });
  });
});
