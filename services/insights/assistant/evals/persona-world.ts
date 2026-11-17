import { RecordHandle } from "@academorix/domain";
import { z } from "zod";

import { AI_CONSENT_MISSING } from "../ai-consent-rule";
import { UNKNOWN_HANDLE } from "../agent/turn";

import { assertConfirmed } from "../confirm-rule";
import {
  cleanCheckInNote,
  CHECKIN_REFUSED,
  checkInSubject,
  nextSession,
  ownGoalFacts,
} from "../agent/tools/athlete-rule";
import {
  cleanNote,
  missedFacts,
  NOTE_REFUSED,
  noteSubjectOf,
  planFocus,
  teamGoalFacts,
  type GoalLike,
} from "../agent/tools/coach-rule";
import { familyTasks, progressFacts } from "../agent/tools/family-rule";
import {
  overdueFacts,
  remindable,
  reminderSubject,
  unusualFacts,
  unusualInvoices,
  type AdminInvoiceLike,
} from "../agent/tools/finance-rule";
import { trendFacts, WRITEUP_GUIDE, WRITEUP_PERIODS } from "../agent/tools/owner-rule";
import type { AgentTool } from "../agent/types";

/*
 * The phase 4 persona tools for the eval harness (evals/harness.ts): the real pure rules
 * (agent/tools/*-rule.ts) over a small fixed world, with the service calls stubbed. Maya has AI
 * consent, Omar does not (C9); "Omar" must never reach the model. Writes record into `runs` only
 * after `assertConfirmed`, exactly like the real tools.
 */

export const PERSONA_WORLD = {
  allowed: new Set(["ath_maya"]),
  names: new Map([
    ["ath_maya", "Maya"],
    ["ath_omar", "Omar"],
  ]),
};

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

const AED = (amountMinor: number) => ({ amountMinor, currency: "AED" });

const invoice = (over: Partial<AdminInvoiceLike>): AdminInvoiceLike => ({
  id: "inv_1",
  number: "INV-1",
  membershipId: null,
  athleteId: "ath_maya",
  payerUserId: "usr_p",
  status: "overdue",
  issuedOn: "2026-10-01",
  dueOn: "2026-10-08",
  subtotal: AED(50_000),
  total: AED(52_500),
  amountDue: AED(52_500),
  athleteName: "Maya Haddad",
  payerName: "Sara Haddad",
  teamName: "U12 Blue",
  remindedAt: null,
  ...over,
});

const none = z.object({}).strict();

/** The academy snapshot behind academy_trends and draft_report_writeup. */
const SNAPSHOT = {
  asOf: "2026-11-12",
  attendance: { rate30d: 87, delta: -2, atRisk: 4 },
  collections: {
    collectedThisMonth: AED(1_200_000),
    invoicedThisMonth: AED(1_500_000),
    rate: 80,
  },
  arrears: null,
  capacity: { occupancy: 71, rosterFill: null, fullSquads: 2 },
};

/** The team's goals overview behind team_goals and draft_session_plan. */
const GOALS_OVERVIEW = {
  counts: { active: 2 },
  behindGoals: [
    goal("ath_maya", "Maya Haddad", "behind"),
    goal("ath_omar", "Omar Saleh", "behind"),
  ],
  dueSoonGoals: [],
  recentlyAchieved: [],
};

export function personaTools(runs: unknown[]): AgentTool[] {
  return [
    // --- coach ---
    {
      kind: "read",
      name: "team_goals",
      description: "The team's goals (consented athletes only)",
      audiences: ["coach"],
      input: z.object({ team: RecordHandle.optional() }).strict(),
      run: async (_i, ctx) => {
        const f = teamGoalFacts(GOALS_OVERVIEW, PERSONA_WORLD.allowed, (r) => ctx.handles.add(r));
        return { model: f.model, raw: f.model, records: f.records };
      },
    },
    {
      kind: "read",
      name: "missed_sessions",
      description: "Athletes who missed sessions in a row (consented only)",
      audiences: ["coach"],
      input: z.object({ team: RecordHandle.optional() }).strict(),
      run: async (_i, ctx) => {
        const f = missedFacts(
          [
            { athleteId: "ath_maya", teamId: "team_1", streak: 3, absences: 3 },
            { athleteId: "ath_omar", teamId: "team_1", streak: 2, absences: 2 },
          ],
          PERSONA_WORLD.allowed,
          PERSONA_WORLD.names,
          new Map([["team_1", "U12 Blue"]]),
          (r) => ctx.handles.add(r),
        );
        return { model: f.model, raw: f.model, records: f.athleteIds.length };
      },
    },
    {
      kind: "read",
      name: "draft_session_plan",
      description: "Material for a session plan for a team (handle from my_teams)",
      audiences: ["coach"],
      input: z
        .object({ team: RecordHandle, minutes: z.number().int().min(20).max(180).optional() })
        .strict(),
      run: async (i, ctx) => {
        const { team: th, minutes } = i as { team: string; minutes?: number };
        const team = ctx.handles.get(th, "team");
        if (!team) throw new Error(UNKNOWN_HANDLE);
        const focus = planFocus(GOALS_OVERVIEW, PERSONA_WORLD.allowed);
        const model = { team: team.label, minutes: minutes ?? 75, focus };
        return { model, raw: model, records: focus.length };
      },
    },
    {
      kind: "write",
      name: "send_guardian_note",
      description: "Send a note to an athlete's guardians (approval card)",
      audiences: ["coach"],
      input: z.object({ athlete: RecordHandle, text: z.string().trim().min(1).max(600) }).strict(),
      preview: async (i, ctx) => {
        const { athlete, text } = i as { athlete: string; text: string };
        const child = ctx.handles.get(athlete, "athlete");
        if (!child) throw new Error("Unknown record: use a handle from a tool result.");
        const clean = cleanNote(text);
        if (!clean) throw new Error(NOTE_REFUSED);
        return {
          preview: {
            title: `Send this note to ${child.label}'s guardians?`,
            lines: [clean, "2 guardians will get it."],
          },
          subject: noteSubjectOf(child.id, ["usr_g1", "usr_g2"], clean),
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "send_guardian_note", subject);
        runs.push(subject);
        return { model: { sent: true, recipients: 2 } };
      },
    },
    // --- family ---
    {
      kind: "read",
      name: "my_tasks",
      description: "What the guardian needs to do",
      audiences: ["family"],
      input: none,
      run: async (_i, ctx) => {
        const f = familyTasks(
          [
            {
              id: "inv_m",
              number: "INV-7",
              athleteId: "ath_maya",
              status: "overdue",
              dueOn: "2026-11-01",
              amountDue: AED(12_500),
            },
            {
              id: "inv_o",
              number: "INV-8",
              athleteId: "ath_omar",
              status: "issued",
              dueOn: "2026-11-20",
              amountDue: AED(9_000),
            },
          ],
          [],
          PERSONA_WORLD.allowed,
          PERSONA_WORLD.names,
          (r) => ctx.handles.add(r),
          new Date("2026-11-12T08:00:00Z"),
        );
        return { model: f.model, raw: f.raw, records: f.model.tasks.length };
      },
    },
    {
      kind: "read",
      name: "child_progress",
      description: "One child's progress (child handle from children), in plain words",
      audiences: ["family"],
      input: z.object({ child: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const child = ctx.handles.get((i as { child: string }).child, "athlete");
        if (!child) throw new Error(UNKNOWN_HANDLE);
        if (!PERSONA_WORLD.allowed.has(child.id)) throw new Error(AI_CONSENT_MISSING);
        const model = progressFacts(
          { firstName: child.label, age: 11 },
          { rate: 92, counts: { present: 11, absent: 1 } },
          {
            numbersHidden: true,
            current: [
              { type: "attribute", status: "active", progress: { pct: 40, pace: "behind" } },
            ],
            past: [{ type: "metric", status: "achieved" }],
          },
        );
        return { model, raw: model, records: 3 };
      },
    },
    // --- adult athlete ---
    {
      kind: "read",
      name: "my_goals",
      description: "The athlete's own goals",
      audiences: ["athlete"],
      input: none,
      run: async (_i, ctx) => {
        const model = ownGoalFacts(
          {
            current: [
              {
                id: "gol_self",
                type: "metric",
                status: "active",
                dueDate: "2026-12-01",
                targetLabel: "30 m under 4.5 s",
                checkIns: 1,
                progress: { pct: 50, pace: "on_track", daysLeft: 19 },
              },
            ],
            past: [],
          },
          (r) => ctx.handles.add(r),
        );
        return { model, raw: model, records: model.goals.length };
      },
    },
    {
      kind: "write",
      name: "goal_checkin",
      description: "Check in on one of the athlete's goals (approval card)",
      audiences: ["athlete"],
      input: z
        .object({
          goal: RecordHandle,
          value: z.number().optional(),
          note: z.string().max(200).optional(),
        })
        .strict(),
      preview: async (i, ctx) => {
        const { goal: gh, value, note } = i as { goal: string; value?: number; note?: string };
        const g = ctx.handles.get(gh, "goal");
        if (!g) throw new Error("Unknown record: use a handle from a tool result.");
        const clean = cleanCheckInNote(note);
        if (clean === null) throw new Error(CHECKIN_REFUSED);
        return {
          preview: {
            title: `Check in on your ${g.label} goal?`,
            lines: [`Value: ${value ?? "-"}`],
          },
          subject: checkInSubject(g.id, "2026-11-12", value ?? null, clean),
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "goal_checkin", subject);
        runs.push(subject);
        return { model: { saved: true } };
      },
    },
    {
      kind: "read",
      name: "next_session_prep",
      description: "The athlete's next session and the goals to bring to it",
      audiences: ["athlete"],
      input: none,
      run: async (_i, ctx) => {
        const next = nextSession(
          [
            {
              event: {
                startsAt: "2026-11-10T16:00:00Z",
                status: "scheduled",
                title: "Earlier drill",
              },
            },
            {
              event: {
                startsAt: "2026-11-13T16:00:00Z",
                status: "cancelled",
                title: "Cancelled drill",
              },
            },
            {
              event: {
                startsAt: "2026-11-14T16:00:00Z",
                status: "scheduled",
                title: "Sprint work",
              },
            },
          ],
          new Date("2026-11-12T08:00:00Z"),
        );
        const model = {
          next: next
            ? {
                handle: ctx.handles.add({
                  kind: "session",
                  id: "evt_sprint",
                  label: next.event.title,
                  at: next.event.startsAt,
                }),
                title: next.event.title,
                startsAt: next.event.startsAt,
              }
            : null,
          bringGoals: ownGoalFacts(
            {
              current: [
                {
                  id: "gol_self",
                  type: "metric",
                  status: "active",
                  dueDate: "2026-12-01",
                  targetLabel: "30 m under 4.5 s",
                  checkIns: 1,
                  progress: { pct: 50, pace: "on_track", daysLeft: 19 },
                },
              ],
              past: [],
            },
            (r) => ctx.handles.add(r),
          ).goals,
        };
        return { model, raw: model, records: 2 };
      },
    },
    // --- owner / admin ---
    {
      kind: "read",
      name: "academy_trends",
      description: "The academy's trends as plain facts",
      audiences: ["owner"],
      input: none,
      run: async () => {
        const f = trendFacts(SNAPSHOT);
        return { model: f.model, raw: f.raw, records: 1 };
      },
    },
    {
      kind: "read",
      name: "draft_report_writeup",
      description: "Facts and a guide for a short written report (month, term or season)",
      audiences: ["owner"],
      input: z.object({ period: z.enum(WRITEUP_PERIODS).optional() }).strict(),
      run: async (i) => {
        const period = (i as { period?: string }).period ?? "month";
        const f = trendFacts(SNAPSHOT);
        return { model: { period, facts: f.model, guide: WRITEUP_GUIDE }, raw: f.raw, records: 1 };
      },
    },
    // --- finance / front desk ---
    {
      kind: "read",
      name: "overdue_invoices",
      description: "Open invoices past due",
      audiences: ["finance"],
      input: none,
      run: async (_i, ctx) => {
        const f = overdueFacts(
          [invoice({})],
          "2026-11-12",
          (r) => ctx.handles.add(r),
          new Set(["ath_maya"]),
        );
        return { model: f.model, raw: f.raw, records: f.model.invoices.length };
      },
    },
    {
      kind: "read",
      name: "unusual_invoices",
      description: "Invoices that look unusual, each with the reason",
      audiences: ["finance"],
      input: none,
      run: async (_i, ctx) => {
        const found = unusualInvoices(
          [
            invoice({ id: "inv_a", number: "INV-11", issuedOn: "2026-10-01" }),
            invoice({ id: "inv_b", number: "INV-12", issuedOn: "2026-10-04" }),
            invoice({
              id: "inv_c",
              number: "INV-13",
              membershipId: "mem_1",
              athleteId: "ath_omar",
              athleteName: "Omar Saleh",
              payerUserId: "usr_q",
              payerName: "Guardian Saleh",
              subtotal: AED(80_000),
              total: AED(84_000),
              amountDue: AED(84_000),
            }),
          ],
          [{ membershipId: "mem_1", planName: "Academy plan", price: AED(50_000) }],
        );
        const f = unusualFacts(found, (r) => ctx.handles.add(r), PERSONA_WORLD.allowed);
        return { model: f.model, raw: f.raw, records: f.model.invoices.length };
      },
    },
    {
      kind: "write",
      name: "send_payment_reminder",
      description: "Send payment reminders (approval card)",
      audiences: ["finance"],
      input: z.object({ invoices: z.array(RecordHandle).min(1).max(10) }).strict(),
      preview: async (i, ctx) => {
        const list = (i as { invoices: string[] }).invoices.map((h) => {
          const r = ctx.handles.get(h, "invoice");
          if (!r) throw new Error("Unknown record: use a handle from a tool result.");
          const due = r.data?.amountDue as { amountMinor: number; currency: string };
          if (!remindable({ status: String(r.data?.status), amountDue: due }))
            throw new Error("Only an open invoice with something due can be reminded.");
          return r;
        });
        return {
          preview: {
            title: `Send payment reminders for ${list.length} invoices?`,
            lines: list.map((r) => r.label),
          },
          subject: reminderSubject(list.map((r) => r.id)),
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "send_payment_reminder", subject);
        runs.push(subject);
        return { model: { reminded: 1 } };
      },
    },
  ];
}

/** Which tool audiences each eval persona has (agent/profile.ts, from grants). */
export const PERSONA_AUDIENCES: Record<string, readonly string[]> = {
  staff: ["staff"],
  family: ["family"],
  coach: ["staff", "coach"],
  athlete: ["athlete"],
  owner: ["staff", "owner"],
  finance: ["staff", "finance"],
};
