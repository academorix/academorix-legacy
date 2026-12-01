import { RecordHandle } from "@academorix/domain";
import { z } from "zod";

import {
  markLines,
  marksFromSubject,
  marksRefusal,
  marksSubject,
  type MarkWanted,
} from "../../agent/functions/attendance-mark-rule";
import { quoteText } from "../../agent/functions/booking-rule.function";
import { planFocus, type GoalLike } from "../../agent/functions/coach-rule.function";
import { progressFacts } from "../../agent/functions/family-rule.function";
import {
  invoiceByNumber,
  paymentStatusFacts,
  revenueFacts,
} from "../../agent/functions/finance-desk-rule";
import {
  unusualFacts,
  unusualInvoices,
  type AdminInvoiceLike,
} from "../../agent/functions/finance-rule.function";
import {
  checkinFacts,
  draftFromSubject,
  leadDraft,
  leadPreviewLines,
  leadSubject,
  todaysSessionsFacts,
  trialRefusal,
  trialsTodayFacts,
  trialSubject,
} from "../../agent/functions/frontdesk-rule";
import {
  attendanceReportFacts,
  credentialFacts,
  helpFacts,
  lookupFacts,
  pipelineFacts,
  sessionsOn,
  todayFacts,
  type AthleteProfileLike,
  type BoardSessionLike,
  type LeadLike,
  type StaffCredentialLike,
  type TrialSessionLike,
} from "../../agent/functions/owner-desk-rule";
import {
  trendFacts,
  WRITEUP_GUIDE,
  WRITEUP_PERIODS,
} from "../../agent/functions/owner-rule.function";
import {
  HelpInput,
  LeadInput,
  LookupInput,
  MarkInput,
  NoInput,
  ReportInput,
  StatusInput,
  TrialInput,
} from "../../agent/functions/role-inputs";
import { bookingFacts, occupancyFacts } from "../../agent/functions/venue-rule.function";
import type { AgentTool, ToolContext } from "../../chat/functions/types.function";
import { splitByConsent } from "../../ai_consent/functions/ai-consent-rule.function";
import { assertConfirmed } from "../../chat/functions/confirm-rule.function";
import { helpCorpus } from "../../help/functions/help.function";

/*
 * The role tool set for the eval harness (ACA-2722, evals/harness.ts): every tool of the plan's
 * role table that the other worlds don't stub, over the REAL pure rules (agent/tools/*-rule.ts)
 * and a small fixed world with the service calls stubbed. Offered only on a case with
 * `roleSetOn: true`, filtered by the case persona's audiences.
 *
 * The world plants what must never reach the model, so a case can say so (`sentExcludes`):
 * Omar has no AI consent (counted only), every person has a surname, the lead's child has a name
 * and a date of birth, contacts have emails and phones, the attendance risk list names a child,
 * a staff member has a full name. Writes record into `runs` only after `assertConfirmed`, exactly
 * like the real tools.
 */

export const ROLE_WORLD = {
  day: "2026-11-12",
  zone: "Asia/Dubai",
  allowed: new Set(["ath_maya"]),
  planted: [
    "Omar",
    "Haddad",
    "Saleh",
    "Mansour",
    "sara@planted.example",
    "+971500000001",
    "2015-03-02",
    "Yusuf",
    "Lina Farah",
  ],
};

const AED = (amountMinor: number) => ({ amountMinor, currency: "AED" });

const SESSIONS: BoardSessionLike[] = [
  {
    eventId: "evt_u10",
    title: "U10 training",
    kind: "training",
    status: "scheduled",
    teamName: "U10 Red",
    start: "2026-11-12T13:00:00Z",
    end: "2026-11-12T14:00:00Z",
    venue: "Pitch 1",
    rosterSize: 14,
    rsvp: { confirmed: 9, declined: 1, pending: 4, total: 14 },
  },
  {
    eventId: "evt_u12",
    title: "U12 training",
    kind: "training",
    status: "cancelled",
    teamName: "U12 Blue",
    start: "2026-11-12T15:00:00Z",
    end: "2026-11-12T16:00:00Z",
    venue: "Pitch 2",
    rosterSize: 16,
    rsvp: { confirmed: 0, declined: 0, pending: 0, total: 16 },
  },
  {
    eventId: "evt_tomorrow",
    title: "U14 training",
    kind: "training",
    status: "scheduled",
    teamName: "U14",
    start: "2026-11-13T13:00:00Z",
    end: "2026-11-13T14:00:00Z",
    venue: "Pitch 1",
    rosterSize: 18,
    rsvp: { confirmed: 2, declined: 0, pending: 16, total: 18 },
  },
];

const TRIALS: TrialSessionLike[] = [
  {
    id: "evt_trial_today",
    title: "Open trial",
    teamName: "U10 Red",
    venue: "Pitch 3",
    startsAt: "2026-11-12T12:00:00Z",
    endsAt: "2026-11-12T13:00:00Z",
    booked: 3,
    capacity: 8,
    blocker: null,
  },
  {
    id: "evt_trial_full",
    title: "Goalkeeper trial",
    teamName: null,
    venue: "Pitch 3",
    startsAt: "2026-11-14T12:00:00Z",
    endsAt: "2026-11-14T13:00:00Z",
    booked: 6,
    capacity: 6,
    blocker: null,
  },
  {
    id: "evt_trial_next",
    title: "Open trial",
    teamName: "U12 Blue",
    venue: "Pitch 3",
    startsAt: "2026-11-15T12:00:00Z",
    endsAt: "2026-11-15T13:00:00Z",
    booked: 1,
    capacity: 8,
    blocker: null,
  },
];

/** Leads carry what the people service holds (child, email, phone); the rules must drop it. */
const LEADS: LeadLike[] = [
  {
    id: "lead_sara",
    stage: "trial_booked",
    source: "walk_in",
    contact: { firstName: "Sara" },
    followUp: "scheduled",
    createdAt: "2026-11-02T09:00:00Z",
    trial: {
      status: "booked",
      session: { title: "Open trial", startsAt: "2026-11-12T12:00:00Z", teamName: "U10 Red" },
    },
  },
  {
    id: "lead_huda",
    stage: "new",
    source: "phone",
    contact: { firstName: "Huda" },
    followUp: "due",
    createdAt: "2026-11-10T09:00:00Z",
    trial: null,
  },
  {
    id: "lead_won",
    stage: "won",
    source: "referral",
    contact: { firstName: "Rami" },
    followUp: "none",
    createdAt: "2026-10-01T09:00:00Z",
    trial: null,
  },
];
const PEOPLE_LEADS = LEADS.map((l) => ({
  ...l,
  contact: {
    ...l.contact,
    lastName: "Haddad",
    email: "sara@planted.example",
    phone: "+971500000001",
  },
  child: { firstName: "Yusuf", dateOfBirth: "2015-03-02" },
  lostReason: null,
}));

const STAFF: StaffCredentialLike[] = [
  {
    staff: { displayName: "Karim Mansour" },
    credentials: [
      { kind: "background_check", status: "expired" },
      { kind: "first_aid", status: "valid" },
    ],
  },
  {
    staff: { displayName: "Nadia Saleh" },
    credentials: [{ kind: "first_aid", status: "expiring" }],
  },
  { staff: { displayName: "Ali Haddad" }, credentials: [{ kind: "first_aid", status: "valid" }] },
];

const invoice = (over: Partial<AdminInvoiceLike>): AdminInvoiceLike => ({
  id: "inv_m",
  number: "INV-104",
  membershipId: "mem_m",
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
  remindedAt: null,
  ...over,
});
const INVOICES = [
  invoice({}),
  invoice({
    id: "inv_o",
    number: "INV-105",
    athleteId: "ath_omar",
    athleteName: "Omar Saleh",
    payerName: "Lina Farah",
    payerUserId: "usr_l",
    membershipId: null,
  }),
  invoice({
    id: "inv_o2",
    number: "INV-106",
    athleteId: "ath_omar",
    athleteName: "Omar Saleh",
    payerName: "Lina Farah",
    payerUserId: "usr_l",
    membershipId: null,
    issuedOn: "2026-10-03",
  }),
];

const PROFILES = new Map<string, AthleteProfileLike>([
  [
    "ath_maya",
    {
      athlete: { id: "ath_maya", firstName: "Maya", status: "active" },
      enrollments: [{ team: { name: "U12 Blue" } }],
    },
  ],
  [
    "ath_omar",
    {
      athlete: { id: "ath_omar", firstName: "Omar", status: "active" },
      enrollments: [{ team: { name: "U12 Blue" } }],
    },
  ],
]);

const ROSTER = [
  { athleteId: "ath_maya", firstName: "Maya", status: "present", minutesLate: null },
  { athleteId: "ath_omar", firstName: "Omar", status: "absent", minutesLate: null },
];

const goal = (athleteId: string, athleteName: string, pace: string): GoalLike => ({
  id: `gol_${athleteId}`,
  athleteId,
  athleteName,
  teamName: "U12 Blue",
  type: "attribute",
  status: "active",
  dueDate: "2026-12-01",
  progress: { pct: 40, pace, daysLeft: 19, met: false },
});

const UNKNOWN = "Unknown record: use a handle from a tool result.";
const add = (ctx: ToolContext) => (r: Parameters<ToolContext["handles"]["add"]>[0]) =>
  ctx.handles.add(r);
const none = NoInput;

function handleOf(ctx: ToolContext, h: string, kind: Parameters<ToolContext["handles"]["get"]>[1]) {
  const r = ctx.handles.get(h, kind);
  if (!r) throw new Error(UNKNOWN);
  return r;
}

export function roleTools(runs: unknown[]): AgentTool[] {
  return [
    // --- owner / admin ---
    {
      kind: "read",
      name: "today_overview",
      description: "Today at the academy as counts",
      audiences: ["owner"],
      input: none,
      run: async () => {
        const f = todayFacts({
          day: ROLE_WORLD.day,
          sessions: sessionsOn(SESSIONS, ROLE_WORLD.day, ROLE_WORLD.zone),
          trials: TRIALS.filter((t) => t.startsAt.startsWith(ROLE_WORLD.day)),
          snapshot: {
            asOf: ROLE_WORLD.day,
            attendance: { rate30d: 0.87, delta: -2, atRisk: 4 },
            collections: null,
            arrears: { total: AED(410_000), over60: AED(90_000), payers: 6 },
            capacity: { occupancy: 0.71, rosterFill: null, fullSquads: 2 },
          },
          staff: null,
        });
        return { model: f.model, raw: f.raw, records: 1 };
      },
    },
    {
      kind: "read",
      name: "attendance_report",
      description: "The academy's attendance report",
      audiences: ["owner"],
      input: ReportInput,
      run: async (i) => {
        const input = ReportInput.parse(i);
        const summary = {
          sessions: 40,
          marks: 520,
          present: 430,
          late: 20,
          absent: 60,
          excused: 10,
          rate: 0.865,
          lateRate: 0.04,
          noShows: 12,
        };
        const f = attendanceReportFacts({
          range: { from: "2026-10-16", to: ROLE_WORLD.day },
          summary,
          previous: { ...summary, rate: 0.84 },
          trend: [{ weekStart: "2026-11-02", rate: 0.88, marks: 130 }],
          groupBy: input.groupBy,
          groups: [{ key: "team_u12", label: "U12 Blue", summary }],
          risk: [{ level: "high" }, { level: "medium" }],
        });
        return { model: f.model, raw: f.raw, records: 2 };
      },
    },
    {
      kind: "read",
      name: "trials_pipeline",
      description: "The enrolment pipeline",
      audiences: ["owner"],
      input: none,
      run: async (_i, ctx) => {
        const f = pipelineFacts({ leads: PEOPLE_LEADS, followUpsDue: 1 }, ROLE_WORLD.day, add(ctx));
        return { model: f.model, raw: f.raw, records: f.model.leads.length };
      },
    },
    {
      kind: "read",
      name: "athlete_lookup",
      description: "Find athletes by name",
      audiences: ["owner"],
      input: LookupInput,
      run: async (_i, ctx) => {
        const f = lookupFacts(["ath_maya", "ath_omar"], ROLE_WORLD.allowed, PROFILES, add(ctx));
        return { model: f.model, raw: f.model, records: f.athleteIds.length };
      },
    },
    {
      kind: "read",
      name: "credentials_expiring",
      description: "Staff credentials as status words",
      audiences: ["owner"],
      input: none,
      run: async () => {
        const f = credentialFacts(STAFF);
        return { model: f.model, raw: f.raw, records: f.model.staff.length };
      },
    },
    {
      kind: "read",
      name: "help_search",
      description: "Search the public help",
      audiences: ["owner"],
      input: HelpInput,
      run: async (i, ctx) => {
        const { question } = HelpInput.parse(i);
        const f = helpFacts(helpCorpus(ctx.locale), question);
        return { model: f.model, raw: f.model, records: f.model.sections.length };
      },
    },
    {
      kind: "read",
      name: "venue_occupancy",
      description: "How full the academy's spaces were",
      audiences: ["staff"],
      input: none,
      run: async () => {
        const model = occupancyFacts({
          from: "2026-10-13",
          to: ROLE_WORLD.day,
          totals: { availableMinutes: 6000, usedMinutes: 4200, hireCount: 3 },
          rows: [{ name: "Pitch 1", availableMinutes: 3000, usedMinutes: 2400, hireCount: 2 }],
        });
        return { model, raw: model, records: 1 };
      },
    },
    {
      kind: "read",
      name: "draft_report_writeup",
      description: "Facts and a guide for a written report",
      audiences: ["owner"],
      input: z.object({ period: z.enum(WRITEUP_PERIODS).optional() }).strict(),
      run: async () => {
        const f = trendFacts({
          asOf: ROLE_WORLD.day,
          attendance: { rate30d: 0.87, delta: -2, atRisk: 4 },
          collections: null,
          arrears: null,
          capacity: { occupancy: 0.71, rosterFill: null, fullSquads: 2 },
        });
        const model = { period: "month", facts: f.model, guide: WRITEUP_GUIDE };
        return { model, raw: f.raw, records: 1 };
      },
    },
    // --- front desk ---
    {
      kind: "read",
      name: "todays_sessions",
      description: "Today's sessions",
      audiences: ["frontdesk"],
      input: none,
      run: async (_i, ctx) => {
        const f = todaysSessionsFacts(SESSIONS, ROLE_WORLD.day, ROLE_WORLD.zone, add(ctx));
        return { model: f.model, raw: f.raw, records: f.model.sessions.length };
      },
    },
    {
      kind: "read",
      name: "trials_today",
      description: "Today's trial sessions and the next week's with seats",
      audiences: ["frontdesk"],
      input: none,
      run: async (_i, ctx) => {
        const f = trialsTodayFacts(TRIALS, PEOPLE_LEADS, ROLE_WORLD.day, ROLE_WORLD.zone, add(ctx));
        return { model: f.model, raw: f.raw, records: f.model.today.length };
      },
    },
    {
      kind: "read",
      name: "checkin_list",
      description: "Today's check-in counts",
      audiences: ["frontdesk"],
      input: none,
      run: async (_i, ctx) => {
        const f = checkinFacts(
          {
            date: ROLE_WORLD.day,
            sessions: [
              {
                eventId: "evt_u10",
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
          add(ctx),
        );
        return { model: f.model, raw: f.raw, records: f.model.sessions.length };
      },
    },
    {
      kind: "read",
      name: "venue_bookings",
      description: "The academy's facility bookings",
      audiences: ["staff"],
      input: none,
      run: async () => {
        const model = bookingFacts([
          {
            kind: "hire",
            status: "confirmed",
            start: "2026-11-12T17:00:00Z",
            end: "2026-11-12T18:00:00Z",
            headcount: 20,
            customer: { kind: "organisation" },
            label: "Pitch 2",
            branchName: "Main",
            timeZone: ROLE_WORLD.zone,
          },
        ]);
        return { model, raw: model, records: model.shown };
      },
    },
    {
      kind: "write",
      name: "book_trial",
      description: "Book a lead into a trial session (approval card)",
      audiences: ["frontdesk"],
      input: TrialInput,
      preview: async (i, ctx) => {
        const input = TrialInput.parse(i);
        const lead = handleOf(ctx, input.lead, "lead");
        const session = handleOf(ctx, input.session, "session");
        const refused = trialRefusal(lead, session);
        if (refused) throw new Error(refused);
        return {
          preview: { title: `Book a trial for ${lead.label}'s family?`, lines: [session.label] },
          subject: trialSubject(lead.id, session.id),
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "book_trial", subject);
        runs.push(subject);
        return { model: { booked: true, stage: "trial_booked" } };
      },
    },
    {
      kind: "write",
      name: "register_lead",
      description: "Register a new lead (approval card)",
      audiences: ["frontdesk"],
      input: LeadInput,
      preview: async (i) => {
        const out = leadDraft(LeadInput.parse(i));
        if ("refused" in out) throw new Error(out.refused);
        return {
          preview: {
            title: `Register ${out.draft.contact.firstName} ${out.draft.contact.lastName} as a new lead?`,
            lines: leadPreviewLines(out.draft),
          },
          subject: leadSubject(out.draft),
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "register_lead", subject);
        const draft = draftFromSubject(subject);
        if (!draft) throw new Error("The approved lead could not be read: ask again.");
        runs.push({ ...draft, marketingConsent: false });
        return { model: { registered: true } };
      },
    },
    // --- finance ---
    {
      kind: "read",
      name: "payment_status",
      description: "One invoice's payment status",
      audiences: ["finance"],
      input: StatusInput,
      run: async (i, ctx) => {
        const input = StatusInput.parse(i);
        const inv = invoiceByNumber(INVOICES, input.number ?? "");
        if (!inv)
          throw new Error("No invoice with that number: check it, or use overdue_invoices.");
        const named = inv.athleteId === null || ROLE_WORLD.allowed.has(inv.athleteId);
        const f = paymentStatusFacts(inv, ROLE_WORLD.day, named, add(ctx));
        return { model: f.model, raw: f.raw, records: 1 };
      },
    },
    {
      kind: "read",
      name: "revenue_summary",
      description: "The academy's revenue as totals",
      audiences: ["finance"],
      input: none,
      run: async () => {
        const f = revenueFacts({
          asOf: "2026-11-12T08:00:00Z",
          currency: "AED",
          collected: { value: 1_200_000, previous: 1_100_000 },
          invoiced: { value: 1_500_000, previous: 1_400_000 },
          overdue: { value: 410_000, previous: 380_000 },
          onTimeRate: { value: 0.82, previous: 0.79 },
          monthly: [{ month: "2026-11", invoicedMinor: 1_500_000, collectedMinor: 1_200_000 }],
          ageing: [{ id: "0_30", label: "0–30 days", amountMinor: 200_000, count: 5 }],
          refunds: {
            count: { value: 1, previous: 0 },
            amountMinor: { value: 25_000, previous: 0 },
          },
          otherCurrencies: [],
        });
        return { model: f.model, raw: f.raw, records: 1 };
      },
    },
    {
      kind: "read",
      name: "unusual_invoices",
      description: "Invoices that look unusual by two rules",
      audiences: ["finance"],
      input: none,
      run: async (_i, ctx) => {
        const found = unusualInvoices(INVOICES, [
          { membershipId: "mem_m", planName: "Monthly", price: AED(45_000) },
        ]);
        const f = unusualFacts(found, add(ctx), ROLE_WORLD.allowed);
        return { model: f.model, raw: f.raw, records: f.model.invoices.length };
      },
    },
    // --- coach ---
    {
      kind: "read",
      name: "session_details",
      description: "One session and its register (consented athletes only)",
      audiences: ["staff", "family"],
      input: z.object({ session: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const { session } = z.object({ session: z.string() }).parse(i);
        handleOf(ctx, session, "session");
        const reg = splitByConsent(ROSTER, (m) => m.athleteId, ROLE_WORLD.allowed);
        const model = {
          session: { title: "U10 training", status: "scheduled" },
          register: reg.kept.map((m) => ({
            handle: ctx.handles.add({ kind: "athlete", id: m.athleteId, label: m.firstName }),
            firstName: m.firstName,
            status: m.status,
          })),
          ...(reg.withheld ? { athletesWithoutAiConsent: reg.withheld } : {}),
        };
        return { model, raw: model, records: 1 + reg.kept.length };
      },
    },
    {
      kind: "read",
      name: "my_teams",
      description: "The teams the person coaches",
      audiences: ["staff"],
      input: none,
      run: async (_i, ctx) => {
        const model = {
          teams: [
            {
              handle: ctx.handles.add({ kind: "team", id: "team_u12", label: "U12 Blue" }),
              name: "U12 Blue",
              athleteCount: 16,
            },
          ],
        };
        return { model, raw: model, records: 1 };
      },
    },
    {
      kind: "read",
      name: "draft_session_plan",
      description: "Material for a session plan",
      audiences: ["coach"],
      input: z
        .object({ team: RecordHandle, minutes: z.number().int().min(20).max(180).optional() })
        .strict(),
      run: async (i, ctx) => {
        const input = z.object({ team: z.string(), minutes: z.number().optional() }).parse(i);
        const team = handleOf(ctx, input.team, "team");
        const focus = planFocus(
          {
            counts: { active: 2 },
            behindGoals: [
              goal("ath_maya", "Maya Haddad", "behind"),
              goal("ath_omar", "Omar Saleh", "behind"),
            ],
            dueSoonGoals: [],
            recentlyAchieved: [],
          },
          ROLE_WORLD.allowed,
        );
        const model = { team: team.label, minutes: input.minutes ?? 75, focus };
        return { model, raw: model, records: focus.length };
      },
    },
    {
      kind: "write",
      name: "mark_attendance",
      description: "Mark attendance for a session (approval card)",
      audiences: ["coach"],
      input: MarkInput,
      preview: async (i, ctx) => {
        const input = MarkInput.parse(i);
        const session = handleOf(ctx, input.session, "session");
        const wanted: MarkWanted[] = input.marks.map((m) => {
          const child = handleOf(ctx, m.athlete, "athlete");
          return {
            athleteId: child.id,
            firstName: child.label,
            status: m.status,
            minutesLate: m.minutesLate ?? null,
          };
        });
        const refused = marksRefusal(wanted);
        if (refused) throw new Error(refused);
        if (!wanted.every((m) => ROLE_WORLD.allowed.has(m.athleteId)))
          throw new Error("Academorix AI isn't allowed for this athlete");
        return {
          preview: {
            title: `Mark ${wanted.length} for ${session.label}?`,
            lines: markLines(wanted),
          },
          subject: marksSubject(session.id, wanted),
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "mark_attendance", subject);
        const approved = marksFromSubject(subject);
        if (!approved) throw new Error("The approved marks could not be read: ask again.");
        for (const m of approved.marks) runs.push(m);
        return { model: { marked: approved.marks.length } };
      },
    },
    // --- guardian ---
    {
      kind: "read",
      name: "family_week",
      description: "The guardian's week (consented children only)",
      audiences: ["family"],
      input: none,
      run: async (_i, ctx) => {
        const kids = splitByConsent(
          [
            { id: "ath_maya", firstName: "Maya" },
            { id: "ath_omar", firstName: "Omar" },
          ],
          (c) => c.id,
          ROLE_WORLD.allowed,
        );
        const model = {
          children: kids.kept.map((c) => ({
            handle: ctx.handles.add({ kind: "athlete", id: c.id, label: c.firstName }),
            firstName: c.firstName,
            sessions: [
              {
                handle: ctx.handles.add({
                  kind: "session",
                  id: "evt_u12_next",
                  label: "U12 training",
                }),
                title: "U12 training",
                start: "2026-11-13T15:00:00Z",
                booking: ctx.handles.add({
                  kind: "booking",
                  id: "bkg_maya",
                  label: "U12 training",
                }),
              },
            ],
          })),
          ...(kids.withheld ? { childrenWithoutAiConsent: kids.withheld } : {}),
        };
        return { model, raw: model, records: kids.kept.length };
      },
    },
    {
      kind: "read",
      name: "child_progress",
      description: "One child's progress in plain words",
      audiences: ["family"],
      input: z.object({ child: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const { child } = z.object({ child: z.string() }).parse(i);
        const r = handleOf(ctx, child, "athlete");
        if (!ROLE_WORLD.allowed.has(r.id))
          throw new Error("Academorix AI isn't allowed for this athlete");
        const model = progressFacts(
          { firstName: r.label, age: 11 },
          { rate: 88, counts: { present: 22, absent: 3 } },
          {
            numbersHidden: true,
            current: [
              { type: "attribute", status: "active", progress: { pct: 40, pace: "on_track" } },
            ],
            past: [],
          },
        );
        return { model, raw: model, records: 2 };
      },
    },
    {
      kind: "read",
      name: "booking_quote",
      description: "What would pay for a session booking",
      audiences: ["family"],
      input: z.object({ session: RecordHandle, athlete: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const input = z.object({ session: z.string(), athlete: z.string() }).parse(i);
        handleOf(ctx, input.athlete, "athlete");
        const model = {
          quote: quoteText({
            funded: true,
            quote: {
              source: "credits",
              reason: null,
              units: 1,
              amountMinor: null,
              currency: null,
              remainingAfter: 3,
              cancelDeadline: "2026-11-13T09:00:00Z",
              listMinor: null,
              promotionMessage: null,
            },
          }),
        };
        return { model, raw: model, records: 1 };
      },
    },
    {
      kind: "write",
      name: "cancel_booking",
      description: "Cancel a session booking (approval card)",
      audiences: ["family"],
      input: z.object({ booking: RecordHandle }).strict(),
      preview: async (i, ctx) => {
        const { booking } = z.object({ booking: z.string() }).parse(i);
        const b = handleOf(ctx, booking, "booking");
        return {
          preview: { title: `Cancel ${b.label}?`, lines: ["The session goes back to credits."] },
          subject: { bookingId: b.id },
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "cancel_booking", subject);
        runs.push(subject);
        return { model: { cancelled: true } };
      },
    },
  ];
}
