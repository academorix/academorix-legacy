import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { AI_PERMISSIONS, AI_TOOL_PERMISSION, formatMoney } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  assertConfirmed,
  canonicalArgs,
  confirmationApproved,
  confirmedWrite,
  NOT_CONFIRMED,
  writeKey,
  type ConfirmBinding,
} from "../../chat/functions/confirm-rule.function";
import {
  argumentLines,
  neverLineOf,
  textArgumentPaths,
} from "../../ai_consent/functions/security/safety-lines";
import { Handles } from "../../chat/functions/handles.function";
import {
  markKey,
  markLines,
  marksFromSubject,
  marksRefusal,
  marksSubject,
  MARK_LATE_ONLY,
  MARK_TWICE,
  type MarkWanted,
} from "../functions/attendance-mark-rule";
import {
  invoiceByNumber,
  paidOf,
  paymentStatusFacts,
  revenueFacts,
} from "../functions/finance-desk-rule";
import type { AdminInvoiceLike } from "../functions/finance-rule.function";
import {
  checkinFacts,
  draftFromSubject,
  LEAD_CHILD_REFUSED,
  LEAD_CLOSED,
  LEAD_CONTACT_REFUSED,
  LEAD_NAME_REFUSED,
  leadDraft,
  leadPreviewLines,
  leadSubject,
  todaysSessionsFacts,
  type DeskLeadSource,
  TRIAL_FULL,
  TRIAL_NOT_A_TRIAL,
  trialRefusal,
  trialsTodayFacts,
  trialSubject,
} from "../functions/frontdesk-rule";
import {
  AGENT_TOOL_NAMES,
  chatToolOf,
  GUARDIAN_MCP_TOOLS,
  PERSONA_FLAG,
  PERSONA_KEYS,
  PERSONA_TOOL_NAMES,
  ROLE_SET_FLAG,
  ROLE_SET_TOOL_NAMES,
  ROLE_TOOL_SET,
  TOOL_ROLES,
} from "../functions/names.function";
import {
  athleteIdsOf,
  attendanceReportFacts,
  credentialFacts,
  helpFacts,
  helpSections,
  lookupFacts,
  pipelineFacts,
  sessionsOn,
  todayFacts,
  type AttendanceAnalyticsLike,
  type BoardSessionLike,
  type LeadLike,
  type TrialSessionLike,
} from "../functions/owner-desk-rule";
import { trendFacts } from "../functions/owner-rule.function";
import { ROLE_TOOL_INPUTS } from "../functions/role-inputs";
import { daysBetween, firstName, localDay, percentOf } from "../functions/role-facts";

/*
 * The hand-written role tool set (ACA-2722, plan ai-surface §5), threat model
 * apps/academorix/docs/src/internal/security/threat-model-ai-surface.md. Pure, run on every CI run:
 *
 *   the registry   the plan's table, role by role, each tool declared, flagged and permitted
 *   SL             no argument crosses a safety line; no write reaches Messages; no answer field is
 *                  named for a never line (a count of children without AI consent excepted)
 *   TI             no tenant, academy or scope argument is accepted, at any depth
 *   C9 / minimise  a child without an AI "yes" is only counted; names are first names, never a
 *                  date of birth, an email or a phone number; a lead's child is never named
 *   SA / RP        each write runs only with the person's confirmed binding (never the model's
 *                  word, never another tool's), and a replayed approval writes once
 *   money          integer minor units, formatted for the model, never added across currencies
 */

const here = dirname(fileURLToPath(import.meta.url));
/** The agent's tool sources: `functions/` beside this `__tests__` folder. */
const tools = join(here, "..", "functions");
const AED = (amountMinor: number) => ({ amountMinor, currency: "AED" });
const ID = /\b(ath|usr|inv|evt|lead|team|stf)_[A-Za-z0-9]+/;
const ROLE_SET = PERSONA_KEYS.flatMap((k) => [...ROLE_SET_TOOL_NAMES[k]]);
const WRITES = ["book_trial", "register_lead", "mark_attendance"];
const toolSources = readdirSync(tools)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
  .map((f) => readFileSync(join(tools, f), "utf8"))
  .join("\n");
const jsonSchema = (s: z.ZodType) => z.toJSONSchema(s, { io: "input" });
const PLANTED = [
  "Haddad",
  "Saleh",
  "Mansour",
  "Yusuf",
  "sara@planted.example",
  "+971500000001",
  "2015-03-02",
];

/** Every key of an answer at any depth, with the value under it. */
function keysOf(v: unknown, out: [string, unknown][] = []): [string, unknown][] {
  if (Array.isArray(v)) for (const x of v) keysOf(x, out);
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      out.push([k, x]);
      keysOf(x, out);
    }
  return out;
}

/** An answer's field names never cross a never line; a count of withheld children is allowed. */
function expectCleanFields(model: unknown) {
  const crossing = keysOf(model)
    .filter(([k, v]) =>
      k.endsWith("WithoutAiConsent")
        ? typeof v !== "number" && typeof v !== "boolean"
        : neverLineOf(k) !== null,
    )
    .map(([k]) => k);
  expect(crossing).toEqual([]);
}

// --- the registry -------------------------------------------------------------------------------

describe("the role tool set registry (the plan's table)", () => {
  it("lists every role of the table with the plan's tools", () => {
    expect([...TOOL_ROLES]).toEqual(["owner", "frontdesk", "finance", "coach", "guardian"]);
    expect(ROLE_TOOL_SET.owner).toHaveLength(9);
    expect(ROLE_TOOL_SET.frontdesk).toHaveLength(6);
    expect(ROLE_TOOL_SET.finance).toHaveLength(5);
    expect(ROLE_TOOL_SET.coach).toHaveLength(8);
    // The guardian: the existing five (the MCP billing tools) plus family_week and child_progress.
    expect(ROLE_TOOL_SET.guardian).toEqual([
      ...GUARDIAN_MCP_TOOLS,
      "family_week",
      "child_progress",
    ]);
  });

  it("every name is an agent tool or one of the guardian's MCP tools, served in the chat by an agent tool", () => {
    const mcp = readFileSync(
      join(here, "..", "..", "ai_consent", "functions", "mcp", "billing-tools.ts"),
      "utf8",
    );
    for (const n of GUARDIAN_MCP_TOOLS) expect(mcp, n).toContain(`name: "${n}"`);
    for (const role of TOOL_ROLES)
      for (const n of ROLE_TOOL_SET[role]) {
        expect(AGENT_TOOL_NAMES, `${role}: ${n}`).toContain(chatToolOf(n));
        expect(toolSources, n).toContain(`name: "${chatToolOf(n)}"`);
      }
  });

  it("each added tool belongs to one persona, is new (never a phase 4 tool) and has a schema", () => {
    expect(new Set(ROLE_SET).size).toBe(ROLE_SET.length);
    const phase4 = new Set(PERSONA_KEYS.flatMap((k) => [...PERSONA_TOOL_NAMES[k]]));
    for (const n of ROLE_SET) {
      expect(phase4.has(n), n).toBe(false);
      expect(Object.keys(ROLE_TOOL_INPUTS), n).toContain(n);
    }
    expect(Object.keys(ROLE_TOOL_INPUTS).sort()).toEqual([...ROLE_SET].sort());
    // The persona's added tools are in that role's row of the table.
    const rows: [readonly string[], readonly string[]][] = [
      [ROLE_SET_TOOL_NAMES.owner, ROLE_TOOL_SET.owner],
      [ROLE_SET_TOOL_NAMES.frontdesk, ROLE_TOOL_SET.frontdesk],
      [ROLE_SET_TOOL_NAMES.finance, ROLE_TOOL_SET.finance],
      [ROLE_SET_TOOL_NAMES.coach, ROLE_TOOL_SET.coach],
    ];
    for (const [added, row] of rows) for (const n of added) expect(row, n).toContain(n);
    expect(ROLE_SET_TOOL_NAMES.family).toEqual([]);
    expect(ROLE_SET_TOOL_NAMES.athlete).toEqual([]);
  });

  it("is behind its own flag and the front desk persona's flag", () => {
    expect(ROLE_SET_FLAG).toBe("ai.tools.roleSet");
    expect(PERSONA_FLAG.frontdesk).toBe("ai.personas.frontdesk");
    expect(PERSONA_TOOL_NAMES.frontdesk).toEqual([]);
  });

  it("every tool has its AI permission; reads never map to an act, writes always do", () => {
    const kind = (n: string) => AI_PERMISSIONS.find((p) => p.id === AI_TOOL_PERMISSION[n])?.kind;
    for (const n of ROLE_SET) expect(kind(n), n).toBe(WRITES.includes(n) ? "act" : kind(n));
    for (const n of ROLE_SET.filter((x) => !WRITES.includes(x))) expect(kind(n), n).not.toBe("act");
    for (const n of WRITES) expect(kind(n), n).toBe("act");
  });
});

// --- SL and TI: what the model may write --------------------------------------------------------

describe("the safety lines over every role tool's input (threat SL, TI)", () => {
  it("no argument, at any depth, is named for a consent, a date of birth, pickup, medical, a message or a document", () => {
    for (const [name, schema] of Object.entries(ROLE_TOOL_INPUTS))
      expect({ name, lines: argumentLines(jsonSchema(schema)) }).toEqual({ name, lines: [] });
    for (const [name, schema] of Object.entries(ROLE_TOOL_INPUTS))
      expect(JSON.stringify(jsonSchema(schema)), name).not.toMatch(/birth|dob\b|consent/i);
  });

  it("refuses a tenant, academy or scope argument and any undeclared argument, at any depth", () => {
    const valid: Record<string, Record<string, unknown>> = {
      today_overview: {},
      attendance_report: { period: "4w" },
      trials_pipeline: {},
      athlete_lookup: { name: "Maya" },
      credentials_expiring: {},
      help_search: { question: "How do I invite a coach?" },
      todays_sessions: {},
      trials_today: {},
      checkin_list: {},
      book_trial: { lead: "r1", session: "r2" },
      register_lead: {
        firstName: "Huda",
        lastName: "Karim",
        phone: "+971501234567",
        source: "phone",
      },
      payment_status: { number: "INV-1" },
      revenue_summary: {},
      mark_attendance: { session: "r1", marks: [{ athlete: "r2", status: "present" }] },
    };
    for (const [name, schema] of Object.entries(ROLE_TOOL_INPUTS)) {
      const ok = valid[name] ?? {};
      expect(schema.safeParse(ok).success, name).toBe(true);
      for (const key of [
        "tenantId",
        "academyId",
        "scopeId",
        "tenant",
        "approvalToken",
        "confirmed",
      ])
        expect(schema.safeParse({ ...ok, [key]: "tnt_other" }).success, `${name}.${key}`).toBe(
          false,
        );
    }
    // Nested too: a mark row can't carry a tenant or a note.
    const mark = ROLE_TOOL_INPUTS.mark_attendance;
    expect(
      mark?.safeParse({
        session: "r1",
        marks: [{ athlete: "r2", status: "present", tenantId: "t" }],
      }).success,
    ).toBe(false);
    expect(
      mark?.safeParse({ session: "r1", marks: [{ athlete: "r2", status: "present", note: "x" }] })
        .success,
    ).toBe(false);
    // A record id is never an input: handles only.
    expect(
      ROLE_TOOL_INPUTS.book_trial?.safeParse({ lead: "lead_abc", session: "r2" }).success,
    ).toBe(false);
  });

  it("never breaks attendance down by athlete or coach (a group label would name a person)", () => {
    const report = ROLE_TOOL_INPUTS.attendance_report;
    for (const groupBy of ["athlete", "coach"])
      expect(report?.safeParse({ period: "4w", groupBy }).success, groupBy).toBe(false);
  });

  it("no write reaches Messages, and no write takes free text beyond a new lead's own names", () => {
    for (const f of ["frontdesk.ts", "attendance-mark.ts", "owner-desk.ts", "finance-desk.ts"]) {
      const src = readFileSync(join(tools, f), "utf8");
      expect(src, f).not.toMatch(/\bmessaging\b|\bsafety\.|\bmedical\b/);
    }
    expect(textArgumentPaths(jsonSchema(ROLE_TOOL_INPUTS.mark_attendance ?? z.never()))).toEqual(
      [],
    );
    expect(textArgumentPaths(jsonSchema(ROLE_TOOL_INPUTS.book_trial ?? z.never()))).toEqual([]);
  });
});

// --- owner / admin rules ------------------------------------------------------------------------

const session = (over: Partial<BoardSessionLike>): BoardSessionLike => ({
  eventId: "evt_1",
  title: "U10 training",
  kind: "training",
  status: "scheduled",
  teamName: "U10 Red",
  start: "2026-11-12T13:00:00Z",
  end: "2026-11-12T14:00:00Z",
  venue: "Pitch 1",
  rosterSize: 14,
  rsvp: { confirmed: 9, declined: 1, pending: 4, total: 14 },
  ...over,
});

const trial = (over: Partial<TrialSessionLike>): TrialSessionLike => ({
  id: "evt_t",
  title: "Open trial",
  teamName: "U10 Red",
  venue: "Pitch 3",
  startsAt: "2026-11-12T12:00:00Z",
  endsAt: "2026-11-12T13:00:00Z",
  booked: 3,
  capacity: 8,
  blocker: null,
  ...over,
});

/** A lead as people answers it: the child, email and phone ride along; the rules drop them. */
const lead = (over: Partial<LeadLike>): LeadLike => {
  const base = {
    id: "lead_1",
    stage: "new",
    source: "phone",
    contact: {
      firstName: "Sara Haddad",
      lastName: "Haddad",
      email: "sara@planted.example",
      phone: "+971500000001",
    },
    child: { firstName: "Yusuf", dateOfBirth: "2015-03-02" },
    followUp: "due",
    createdAt: "2026-11-02T09:00:00Z",
    trial: null,
    ...over,
  };
  return base;
};

describe("today_overview", () => {
  it("counts the academy's own day, never names anyone, and says what the person can't see", () => {
    const f = todayFacts({
      day: "2026-11-12",
      sessions: [session({}), session({ eventId: "evt_2", status: "cancelled" })],
      trials: [trial({})],
      snapshot: null,
      staff: [
        {
          staff: { displayName: "Karim Mansour" },
          credentials: [{ kind: "first_aid", status: "expired" }],
        },
        { staff: { displayName: "Nadia Saleh" } },
      ],
    });
    expect(f.model.sessions).toEqual({
      total: 1,
      cancelled: 1,
      athletesExpected: 14,
      rsvpConfirmed: 9,
    });
    expect(f.model.trials).toEqual({ sessions: 1, booked: 3, seatsLeft: 5 });
    expect(f.model.staffChecks).toMatchObject({ withExpired: 1, unknown: 1 });
    expect(f.model.notAvailable).toEqual(["attendance", "arrears"]);
    for (const p of PLANTED) expect(JSON.stringify(f.model)).not.toContain(p);
    expectCleanFields(f.model);
  });

  it("finds the academy's day in its own time zone", () => {
    // 21:30 UTC on the 12th is already the 13th in Dubai.
    expect(localDay("2026-11-12T21:30:00Z", "Asia/Dubai")).toBe("2026-11-13");
    expect(localDay("2026-11-12T21:30:00Z", "Not/AZone")).toBe("2026-11-12");
    const list = [
      session({ start: "2026-11-12T21:30:00Z" }),
      session({ start: "2026-11-12T08:00:00Z" }),
    ];
    expect(sessionsOn(list, "2026-11-13", "Asia/Dubai")).toHaveLength(1);
  });
});

describe("attendance_report", () => {
  const summary = {
    sessions: 40,
    marks: 520,
    present: 430,
    late: 20,
    absent: 60,
    excused: 10,
    rate: 0.86,
    lateRate: 0.04,
    noShows: 12,
  };
  const report = (groupBy: string): AttendanceAnalyticsLike => ({
    range: { from: "2026-10-16", to: "2026-11-12" },
    summary,
    previous: { ...summary, rate: 0.84 },
    trend: [{ weekStart: "2026-11-02", rate: 0.88, marks: 130 }],
    groupBy,
    groups: [{ key: "k", label: groupBy === "athlete" ? "Omar Saleh" : "U12 Blue", summary }],
    risk: [{ level: "high" }, { level: "high" }, { level: "medium" }],
  });

  it("gives rates as whole percents, the change in points and at-risk athletes as counts", () => {
    const f = attendanceReportFacts(report("team"));
    expect(f.model).toMatchObject({ ratePercent: 86, previousRatePercent: 84, changeInPoints: 2 });
    expect(f.model.athletesAtRiskByLevel).toEqual({ high: 2, medium: 1 });
    expect(f.model.groups).toEqual([
      expect.objectContaining({ name: "U12 Blue", ratePercent: 86 }),
    ]);
    expectCleanFields(f.model);
  });

  it("drops the groups of any breakdown that would name a person", () => {
    const f = attendanceReportFacts(report("athlete"));
    expect("groups" in f.model).toBe(false);
    expect(JSON.stringify(f.model)).not.toContain("Omar");
  });
});

describe("trials_pipeline", () => {
  it("names a lead by the contact's first name only: never the child, a surname, an email or a phone", () => {
    const h = new Handles();
    const f = pipelineFacts(
      {
        leads: [
          lead({}),
          lead({
            id: "lead_2",
            stage: "trial_booked",
            trial: {
              status: "booked",
              session: { title: "Open trial", startsAt: "2026-11-14T12:00:00Z", teamName: null },
            },
          }),
          lead({ id: "lead_3", stage: "won" }),
          lead({ id: "lead_4", stage: "lost" }),
        ],
        followUpsDue: 1,
      },
      "2026-11-12",
      (r) => h.add(r),
    );
    expect(f.model.open).toBe(2);
    expect(f.model.byStage).toEqual({ new: 1, trial_booked: 1, won: 1, lost: 1 });
    expect(f.model.trialsBookedInTheNext7Days).toBe(1);
    expect(f.model.wonPercentOfClosed).toBe(50);
    expect(f.model.leads.map((l) => l.contact)).toEqual(["Sara", "Sara"]);
    // Oldest stage first: the new lead, then the booked one.
    expect(f.model.leads.map((l) => l.stage)).toEqual(["new", "trial_booked"]);
    const text = JSON.stringify(f.model);
    for (const p of PLANTED) expect(text).not.toContain(p);
    expect(text).not.toMatch(ID);
    expect(h.get(f.model.leads[0]?.handle, "lead")?.data).toEqual({ stage: "new" });
    expectCleanFields(f.model);
  });
});

describe("athlete_lookup", () => {
  it("shows athletes with AI consent by first name, team and status; counts the rest", () => {
    const h = new Handles();
    const ids = athleteIdsOf([
      { kind: "athlete", athleteId: "ath_maya" },
      { kind: "guardian", athleteId: "ath_maya" },
      { kind: "athlete", athleteId: "ath_omar" },
    ]);
    expect(ids).toEqual(["ath_maya", "ath_omar"]);
    const f = lookupFacts(
      ids,
      new Set(["ath_maya"]),
      new Map([
        [
          "ath_maya",
          {
            athlete: { id: "ath_maya", firstName: "Maya Haddad", status: "active" },
            enrollments: [{ team: { name: "U12 Blue" } }],
          },
        ],
        [
          "ath_omar",
          { athlete: { id: "ath_omar", firstName: "Omar", status: "active" }, enrollments: [] },
        ],
      ]),
      (r) => h.add(r),
    );
    expect(f.model.athletes).toEqual([
      { handle: "r1", firstName: "Maya", status: "active", teams: ["U12 Blue"] },
    ]);
    expect(f.model.athletesWithoutAiConsent).toBe(1);
    expect(f.athleteIds).toEqual(["ath_maya"]);
    expect(JSON.stringify(f.model)).not.toMatch(/Omar|Haddad|ath_/);
    expectCleanFields(f.model);
  });
});

describe("credentials_expiring", () => {
  it("gives status words and first names only, expired first; never a date or a reference", () => {
    const f = credentialFacts([
      {
        staff: { displayName: "Nadia Saleh" },
        credentials: [{ kind: "first_aid", status: "expiring" }],
      },
      {
        staff: { displayName: "Karim Mansour" },
        credentials: [
          { kind: "background_check", status: "expired" },
          { kind: "first_aid", status: "valid" },
        ],
      },
      {
        staff: { displayName: "Ali Haddad" },
        credentials: [{ kind: "first_aid", status: "valid" }],
      },
    ]);
    expect(f.model.staff).toEqual([
      { firstName: "Karim", needs: [{ kind: "background_check", status: "expired" }] },
      { firstName: "Nadia", needs: [{ kind: "first_aid", status: "expiring" }] },
    ]);
    expect(f.model).toMatchObject({ staff: expect.any(Array), withExpired: 1, withExpiring: 1 });
    expect(JSON.stringify(f.model)).not.toMatch(/Saleh|Mansour|Haddad|\d{4}-\d{2}-\d{2}/);
    expectCleanFields(f.model);
  });
});

describe("help_search", () => {
  const corpus =
    "## Announcements\nAnnouncements lets you notify a team.\nHow to: Write the message and pick the audience.\n\n## Approvals\nApprovals collects things that need a yes or no.";

  it("reads the corpus by section and keeps the best matches, title words first", () => {
    expect(helpSections(corpus).map((s) => s.title)).toEqual(["Announcements", "Approvals"]);
    const f = helpFacts(corpus, "How do I send an announcement to a team?");
    expect(f.model.sections.map((s) => s.title)).toEqual(["Announcements"]);
    expect(f.model.source).toBe("help.academorix.com");
  });

  it("says when nothing matches instead of inventing a page", () => {
    expect(helpFacts(corpus, "zzz qqq").model).toMatchObject({
      sections: [],
      found: expect.any(String),
    });
  });
});

describe("the owner's trends (academy_trends, draft_report_writeup)", () => {
  it("reads the snapshot's 0–1 ratios as whole percents (they were sent unscaled before)", () => {
    const f = trendFacts({
      asOf: "2026-11-12",
      attendance: { rate30d: 0.87, delta: -2, atRisk: 4 },
      collections: null,
      arrears: null,
      capacity: { occupancy: 0.71, rosterFill: 0.9, fullSquads: 2 },
    });
    expect(f.model.attendance.ratePercentLast30Days).toBe(87);
    expect(f.model.capacity).toEqual({
      occupancyPercent: 71,
      rosterFillPercent: 90,
      fullSquads: 2,
    });
  });
});

// --- front desk rules ---------------------------------------------------------------------------

describe("todays_sessions and checkin_list", () => {
  it("lists only today's sessions, earliest first, with handles instead of ids", () => {
    const h = new Handles();
    const f = todaysSessionsFacts(
      [
        session({ eventId: "evt_b", start: "2026-11-12T15:00:00Z" }),
        session({ eventId: "evt_a", start: "2026-11-12T09:00:00Z" }),
        session({ eventId: "evt_c", start: "2026-11-13T09:00:00Z" }),
      ],
      "2026-11-12",
      "UTC",
      (r) => h.add(r),
    );
    expect(f.model.count).toBe(2);
    expect(f.model.sessions.map((s) => s.start)).toEqual([
      "2026-11-12T09:00:00Z",
      "2026-11-12T15:00:00Z",
    ]);
    expect(JSON.stringify(f.model)).not.toMatch(ID);
    expectCleanFields(f.model);
  });

  it("the check-in list is counts per session: no child, no pickup", () => {
    const h = new Handles();
    const f = checkinFacts(
      {
        date: "2026-11-12",
        sessions: [
          {
            eventId: "evt_1",
            title: "U10 training",
            teamName: "U10 Red",
            startsAt: "2026-11-12T13:00:00Z",
            endsAt: "2026-11-12T14:00:00Z",
            phase: "arriving",
            cancelled: false,
            counts: { expected: 14, here: 6, notComing: 1, total: 14 },
          },
        ],
      },
      (r) => h.add(r),
    );
    expect(f.model.totals).toEqual({ expected: 14, here: 6, notComing: 1 });
    expect(JSON.stringify(f.model)).not.toMatch(/pick|athlete|ath_/i);
    expectCleanFields(f.model);
  });
});

describe("trials_today and book_trial", () => {
  const trials = [
    trial({ id: "evt_today" }),
    trial({ id: "evt_full", startsAt: "2026-11-14T12:00:00Z", booked: 6, capacity: 6 }),
    trial({ id: "evt_next", startsAt: "2026-11-15T12:00:00Z", booked: 1 }),
    trial({ id: "evt_far", startsAt: "2026-11-30T12:00:00Z", booked: 1 }),
  ];
  const booked = lead({
    id: "lead_b",
    stage: "trial_booked",
    trial: {
      status: "booked",
      session: { title: "Open trial", startsAt: "2026-11-12T12:00:00Z", teamName: null },
    },
  });

  it("today's trials, today's booked leads by contact first name, the next week's with seats", () => {
    const h = new Handles();
    const f = trialsTodayFacts(trials, [booked, lead({})], "2026-11-12", "UTC", (r) => h.add(r));
    expect(f.model.today).toHaveLength(1);
    expect(f.model.bookedToday).toEqual([
      expect.objectContaining({ contact: "Sara", stage: "trial_booked" }),
    ]);
    expect(f.model.upcomingWithSeats.map((t) => t.start)).toEqual(["2026-11-15T12:00:00Z"]);
    const text = JSON.stringify(f.model);
    for (const p of PLANTED) expect(text).not.toContain(p);
    expectCleanFields(f.model);
  });

  it("says when the leads can't be read instead of guessing", () => {
    const f = trialsTodayFacts(trials, null, "2026-11-12", "UTC", (r) => new Handles().add(r));
    expect(f.model.bookedToday).toBe("not available");
  });

  it("refuses a closed lead, a session that is not a trial and a full or closed trial", () => {
    const open = { data: { trial: true, booked: 1, capacity: 8, blocker: null } };
    expect(trialRefusal({ data: { stage: "won" } }, open)).toBe(LEAD_CLOSED);
    expect(trialRefusal({ data: { stage: "lost" } }, open)).toBe(LEAD_CLOSED);
    expect(trialRefusal({ data: { stage: "new" } }, { data: {} })).toBe(TRIAL_NOT_A_TRIAL);
    expect(trialRefusal({ data: { stage: "new" } }, { data: { ...open.data, booked: 8 } })).toBe(
      TRIAL_FULL,
    );
    expect(
      trialRefusal({ data: { stage: "new" } }, { data: { ...open.data, blocker: "closed" } }),
    ).toBe(TRIAL_FULL);
    expect(trialRefusal({ data: { stage: "contacted" } }, open)).toBeNull();
    expect(trialSubject("lead_1", "evt_1")).toEqual({ leadId: "lead_1", sessionId: "evt_1" });
  });
});

describe("register_lead", () => {
  const base: { firstName: string; lastName: string; source: DeskLeadSource } = {
    firstName: " Huda ",
    lastName: "Karim",
    source: "phone",
  };

  it("saves exactly what was typed, trimmed; never a consent and never a date of birth", () => {
    const out = leadDraft({ ...base, phone: " +971 50 123 4567 ", childFirstName: "Adam" });
    expect(out).toEqual({
      draft: {
        source: "phone",
        contact: { firstName: "Huda", lastName: "Karim", email: null, phone: "+971 50 123 4567" },
        child: { firstName: "Adam" },
      },
    });
    if (!("draft" in out)) throw new Error("expected a draft");
    const subject = leadSubject(out.draft);
    expect(JSON.stringify(subject)).not.toMatch(/consent|birth/i);
    expect(draftFromSubject(subject)).toEqual(out.draft);
    expect(leadPreviewLines(out.draft)).toEqual([
      "Contact: Huda Karim",
      "Phone: +971 50 123 4567",
      "Child: Adam",
      "Came from: phone",
      "No marketing consent is recorded: the family gives it in the app.",
    ]);
  });

  it("refuses a missing or invalid contact, a non-name and a child's full name", () => {
    expect(leadDraft(base)).toEqual({ refused: LEAD_CONTACT_REFUSED });
    expect(leadDraft({ ...base, email: "not-an-email" })).toEqual({
      refused: LEAD_CONTACT_REFUSED,
    });
    expect(leadDraft({ ...base, phone: "12" })).toEqual({ refused: LEAD_CONTACT_REFUSED });
    expect(leadDraft({ ...base, firstName: "<script>", phone: "+971501234567" })).toEqual({
      refused: LEAD_NAME_REFUSED,
    });
    expect(leadDraft({ ...base, phone: "+971501234567", childFirstName: "Adam Karim" })).toEqual({
      refused: LEAD_CHILD_REFUSED,
    });
  });

  it("reads back only a well-formed approved subject", () => {
    expect(
      draftFromSubject({ source: "fax", contact: { firstName: "a", lastName: "b" } }),
    ).toBeNull();
    expect(draftFromSubject({ source: "phone", contact: "x" })).toBeNull();
  });
});

// --- finance rules ------------------------------------------------------------------------------

const inv = (over: Partial<AdminInvoiceLike>): AdminInvoiceLike => ({
  id: "inv_1",
  number: "INV-104",
  membershipId: null,
  athleteId: "ath_maya",
  payerUserId: "usr_p",
  status: "partially_paid",
  issuedOn: "2026-10-01",
  dueOn: "2026-10-08",
  subtotal: AED(50_000),
  total: AED(52_500),
  amountDue: AED(20_000),
  athleteName: "Maya Haddad",
  payerName: "Sara Haddad",
  teamName: "U12 Blue",
  remindedAt: "2026-11-01T08:00:00Z",
  ...over,
});

describe("payment_status", () => {
  it("finds an invoice by number whatever the case and spacing", () => {
    expect(invoiceByNumber([inv({})], " inv-104 ")?.id).toBe("inv_1");
    expect(invoiceByNumber([inv({})], "INV-999")).toBeNull();
  });

  it("works out what was paid in integer minor units, within one currency only", () => {
    expect(paidOf(inv({}))).toEqual(AED(32_500));
    expect(paidOf(inv({ amountDue: { amountMinor: 1, currency: "USD" } }))).toBeNull();
  });

  it("names the payer and athlete by first name only, and only with the child's AI consent", () => {
    const named = paymentStatusFacts(inv({}), "2026-11-12", true, (r) => new Handles().add(r));
    expect(named.model).toMatchObject({
      number: "INV-104",
      paid: formatMoney(AED(32_500)),
      amountDue: formatMoney(AED(20_000)),
      daysOverdue: 35,
      remindedOn: "2026-11-01",
      payer: "Sara",
      athlete: "Maya",
    });
    expect(named.athleteIds).toEqual(["ath_maya"]);
    const unnamed = paymentStatusFacts(inv({}), "2026-11-12", false, (r) => new Handles().add(r));
    expect(JSON.stringify(unnamed.model)).not.toMatch(/Sara|Maya|Haddad|U12/);
    expect(unnamed.athleteIds).toEqual([]);
    expect(named.raw.paid).toEqual(AED(32_500));
    for (const m of [named.model, unnamed.model]) {
      expect(JSON.stringify(m)).not.toMatch(ID);
      expectCleanFields(m);
    }
  });
});

describe("revenue_summary", () => {
  it("formats totals from minor units and keeps other currencies apart, never added", () => {
    const f = revenueFacts({
      asOf: "2026-11-12T08:00:00Z",
      currency: "AED",
      collected: { value: 1_200_000, previous: 1_100_000 },
      invoiced: { value: 1_500_000, previous: null },
      overdue: { value: 410_000, previous: 380_000 },
      onTimeRate: { value: 0.82, previous: 0.79 },
      monthly: [{ month: "2026-11", invoicedMinor: 1_500_000, collectedMinor: 1_200_000 }],
      ageing: [{ id: "0_30", label: "0–30 days", amountMinor: 200_000, count: 5 }],
      refunds: { count: { value: 1, previous: 0 }, amountMinor: { value: 25_000, previous: 0 } },
      otherCurrencies: [
        { currency: "USD", invoicedMinor: 10_000, collectedMinor: 5_000, overdueMinor: 0 },
      ],
    });
    expect(f.model.collected).toEqual({
      thisMonth: formatMoney(AED(1_200_000)),
      lastMonth: formatMoney(AED(1_100_000)),
    });
    expect(f.model.invoiced.lastMonth).toBeNull();
    expect(f.model.onTimePercent).toEqual({ thisMonth: 82, lastMonth: 79 });
    expect(f.model.otherCurrenciesNotAdded).toEqual([
      expect.objectContaining({
        currency: "USD",
        invoiced: formatMoney({ amountMinor: 10_000, currency: "USD" }),
      }),
    ]);
    expect(f.raw.collected).toEqual(AED(1_200_000));
    expectCleanFields(f.model);
  });
});

// --- mark_attendance ----------------------------------------------------------------------------

describe("mark_attendance", () => {
  const maya: MarkWanted = {
    athleteId: "ath_maya",
    firstName: "Maya",
    status: "late",
    minutesLate: 5,
  };
  const sam: MarkWanted = {
    athleteId: "ath_sam",
    firstName: "Sam",
    status: "present",
    minutesLate: null,
  };

  it("refuses one athlete twice and minutes late on anything but a late mark", () => {
    expect(marksRefusal([maya, sam])).toBeNull();
    expect(marksRefusal([maya, { ...maya, status: "absent", minutesLate: null }])).toBe(MARK_TWICE);
    expect(marksRefusal([{ ...sam, minutesLate: 3 }])).toBe(MARK_LATE_ONLY);
  });

  it("binds the approval to the session and the marks, in a fixed order, and reads them back", () => {
    const a = marksSubject("evt_1", [sam, maya]);
    expect(canonicalArgs(a)).toBe(canonicalArgs(marksSubject("evt_1", [maya, sam])));
    expect(marksFromSubject(a)).toEqual({
      eventId: "evt_1",
      marks: [
        { athleteId: "ath_maya", status: "late", minutesLate: 5 },
        { athleteId: "ath_sam", status: "present", minutesLate: null },
      ],
    });
    expect(
      marksFromSubject({ eventId: "evt_1", marks: [{ athleteId: "ath_x", status: "gone" }] }),
    ).toBeNull();
    expect(markLines([maya, sam])).toEqual(["Maya: late (5 min)", "Sam: present"]);
  });

  it("a replayed approval writes each mark once: one stable key per athlete, never shared", () => {
    const key = writeKey("tok-1", "chat");
    expect(markKey(key, "ath_maya")).toBe(markKey(writeKey("tok-1", "chat"), "ath_maya"));
    expect(markKey(key, "ath_maya")).not.toBe(markKey(key, "ath_sam"));
    expect(markKey(key, "ath_maya")).not.toBe(markKey(writeKey("tok-2", "chat"), "ath_maya"));
    expect(markKey(key, "ath_maya").startsWith(key)).toBe(true);
  });
});

// --- SA / RP: no write runs on the model's word -------------------------------------------------

describe("self-approval and replay (threat SA, RP)", () => {
  const subjects: Record<string, Record<string, unknown>> = {
    book_trial: trialSubject("lead_1", "evt_1"),
    register_lead: {
      source: "phone",
      contact: { firstName: "Huda", lastName: "Karim", email: null, phone: "+971501234567" },
      child: null,
    },
    mark_attendance: marksSubject("evt_1", [
      { athleteId: "ath_maya", firstName: "Maya", status: "present", minutesLate: null },
    ]),
  };
  const binding = (tool: string, subject: Record<string, unknown>): ConfirmBinding => ({
    channel: "chat",
    tool,
    args: canonicalArgs({}),
    subject: canonicalArgs(subject),
    turnId: "t1",
    toolCallId: "c1",
  });

  it("each write runs only with the person's confirmed binding for that tool and that subject", () => {
    for (const [tool, subject] of Object.entries(subjects)) {
      const ok = confirmedWrite("tok-press", binding(tool, subject));
      expect(assertConfirmed(ok, tool, subject), tool).toBe("tok-press");
      // No confirmation (the model's word, typed text, a tool argument): refused.
      expect(() => assertConfirmed(null, tool, subject), tool).toThrow(NOT_CONFIRMED);
      // Another tool's press can't run this one.
      const other = confirmedWrite("tok-press", binding("send_payment_reminder", subject));
      expect(() => assertConfirmed(other, tool, subject), tool).toThrow(NOT_CONFIRMED);
      // A press for other records can't run these.
      const changed = { ...subject, leadId: "lead_other", eventId: "evt_other", source: "event" };
      expect(() => assertConfirmed(ok, tool, changed), tool).toThrow(NOT_CONFIRMED);
    }
  });

  it("outside the app (MCP) a stored confirmation is never approved until the person presses a control", () => {
    const stored = {
      channel: "mcp",
      tool: "book_trial",
      args: canonicalArgs({}),
      subject: canonicalArgs(subjects.book_trial ?? {}),
      turnId: null,
      toolCallId: null,
      expiresAt: Date.now() + 60_000,
    };
    expect(confirmationApproved(stored)).toBe(false);
    expect(confirmationApproved({ ...stored, pressedBy: "model" })).toBe(false);
  });
});

describe("shared helpers", () => {
  it("first names, percents and days", () => {
    expect(firstName("  Maya   Haddad ")).toBe("Maya");
    expect(firstName(null)).toBe("");
    expect(percentOf(0.875)).toBe(88);
    expect(percentOf(null)).toBeNull();
    expect(percentOf(Number.NaN)).toBeNull();
    expect(daysBetween("2026-11-01", "2026-11-12T10:00:00Z")).toBe(11);
    expect(daysBetween("2026-11-12", "2026-11-01")).toBe(0);
  });
});
