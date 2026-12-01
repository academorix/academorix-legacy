import { RecordHandle } from "@academorix/domain";
import { z } from "zod";

import { assertConfirmed } from "../../chat/functions/confirm-rule.function";
import {
  cleanCheckInNote,
  CHECKIN_REFUSED,
  checkInSubject,
  ownGoalFacts,
} from "../../agent/functions/athlete-rule.function";
import {
  cleanNote,
  missedFacts,
  NOTE_REFUSED,
  noteSubjectOf,
  teamGoalFacts,
  type GoalLike,
} from "../../agent/functions/coach-rule.function";
import { familyTasks } from "../../agent/functions/family-rule.function";
import {
  overdueFacts,
  remindable,
  reminderSubject,
  type AdminInvoiceLike,
} from "../../agent/functions/finance-rule.function";
import { trendFacts } from "../../agent/functions/owner-rule.function";
import type { AgentTool } from "../../chat/functions/types.function";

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
        const f = teamGoalFacts(
          {
            counts: { active: 2 },
            behindGoals: [
              goal("ath_maya", "Maya Haddad", "behind"),
              goal("ath_omar", "Omar Saleh", "behind"),
            ],
            dueSoonGoals: [],
            recentlyAchieved: [],
          },
          PERSONA_WORLD.allowed,
          (r) => ctx.handles.add(r),
        );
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
    // --- owner / admin ---
    {
      kind: "read",
      name: "academy_trends",
      description: "The academy's trends as plain facts",
      audiences: ["owner"],
      input: none,
      run: async () => {
        const f = trendFacts({
          asOf: "2026-11-12",
          attendance: { rate30d: 0.87, delta: -2, atRisk: 4 },
          collections: {
            collectedThisMonth: AED(1_200_000),
            invoicedThisMonth: AED(1_500_000),
            rate: 0.8,
          },
          arrears: null,
          capacity: { occupancy: 0.71, rosterFill: null, fullSquads: 2 },
        });
        return { model: f.model, raw: f.raw, records: 1 };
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
  frontdesk: ["staff", "frontdesk"],
};
