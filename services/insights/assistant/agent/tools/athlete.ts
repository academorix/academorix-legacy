import { RecordHandle } from "@academorix/domain";
import { development, people, scheduling } from "~encore/clients";
import { z } from "zod";

import { withAgentActor } from "../../../../lib/agent-actor";
import type { AuthData } from "../../../../lib/auth-data";
import { assertAiConsent } from "../../ai-consent";
import { assertConfirmed, writeKey } from "../../confirmations";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "../../minors";
import type { AgentTool } from "../types";
import {
  CHECKIN_NOTE_MAX,
  CHECKIN_REFUSED,
  checkInSubject,
  cleanCheckInNote,
  nextSession,
  ownGoalFacts,
} from "./athlete-rule";
import { record } from "./read";
import { auditToolWrite } from "./write-audit";
import { coded } from "../../../../lib/errors";

/*
 * The adult athlete's phase 4 tools (plan ai-full-scope §2, flag `ai.personas.athlete`, off
 * everywhere). Never for an athlete under 18: the chat refuses them before anything runs
 * (minors.ts), and every tool here checks again. The athlete's own record only (people's
 * relationships, as the caller), and only with their own AI consent (C9). Their own data is not
 * an access-log line (the log is about other people reading a child's data).
 *
 *   my_goals           their active goals: kind, target, progress, pace, check-ins (handles)
 *   goal_checkin       WRITE, behind the approval card: a check-in on one of their goals
 *                      (value and / or a short note), saved through development AS THEM
 *   next_session_prep  their next session (handle, when, where) and the goals to bring to it
 */

type Caller = AuthData & { tenantID: string; userID: string };

const DAY = 86_400_000;

export const NO_ATHLETE_RECORD = "Your athlete profile wasn't found in this academy.";

export function athleteTools(a: Caller): AgentTool[] {
  /** The caller's own athlete id, after the minors and consent checks. */
  async function self(): Promise<string> {
    if (await callerIsMinorAthlete(a))
      throw coded.permissionDenied("assistant_minor_ai_off", MINOR_AI_OFF);
    const { athleteId } = await people.relationships({ authData: a });
    if (!athleteId) throw new Error(NO_ATHLETE_RECORD);
    await assertAiConsent(athleteId, a);
    return athleteId;
  }

  const CheckIn = z
    .object({
      goal: RecordHandle,
      value: z.number().finite().optional(),
      note: z.string().trim().max(CHECKIN_NOTE_MAX).optional(),
    })
    .strict();
  type CheckIn = z.infer<typeof CheckIn>;

  return [
    {
      kind: "read",
      name: "my_goals",
      description:
        "The person's own active development goals: kind, target, progress percent, pace, days left and check-ins so far, each with a handle (for goal_checkin).",
      audiences: ["athlete"],
      input: z.object({}).strict(),
      run: async (_i, ctx) => {
        const athleteId = await self();
        const goals = await development.athleteGoals({ athleteId }, { authData: a });
        const model = ownGoalFacts(goals, (r) => ctx.handles.add(r));
        return { model, raw: model, records: model.goals.length };
      },
    },
    {
      kind: "write",
      name: "goal_checkin",
      description:
        "Record a check-in on one of the person's own goals (goal handle from my_goals): a number towards the target and / or a short note. The person approves it on a card first; nothing is saved unless they approve.",
      audiences: ["athlete"],
      input: CheckIn,
      preview: async (i, ctx) => {
        await self();
        const input = i as CheckIn;
        const goal = record(ctx, input.goal, "goal");
        const note = cleanCheckInNote(input.note);
        if (note === null) throw new Error(CHECKIN_REFUSED);
        if (input.value === undefined && !note) throw new Error("Give a number or a short note.");
        const date = new Date().toISOString().slice(0, 10);
        return {
          preview: {
            title: `Check in on your ${goal.label} goal?`,
            lines: [
              ...(input.value !== undefined ? [`Value: ${input.value}`] : []),
              ...(note ? [note] : []),
              `Date: ${date}`,
            ],
            amount: null,
          },
          subject: checkInSubject(goal.id, date, input.value ?? null, note),
        };
      },
      run: async (confirmed, subject) => {
        const token = assertConfirmed(confirmed, "goal_checkin", subject);
        const channel = confirmed.binding.channel;
        const athleteId = await self(); // minors + consent again at the write
        const key = writeKey(token, channel);
        // The write is the assistant's, made for the member with the member's own rights.
        const agent = withAgentActor(a, "goal_checkin");
        const goalId = String(subject.goalId);
        const value = typeof subject.value === "number" ? subject.value : null;
        const note = String(subject.note ?? "");
        const d = await development.checkInGoal(
          {
            idempotencyKey: key,
            goalId,
            date: String(subject.date),
            value,
            note: note || null,
          },
          { authData: agent },
        );
        await auditToolWrite(a, {
          tool: "goal_checkin",
          channel,
          key,
          target: { type: "goal", id: goalId, athleteId },
        });
        return { model: { saved: true, status: d.status }, records: 1 };
      },
    },
    {
      kind: "read",
      name: "next_session_prep",
      description:
        "The person's next session in the coming week (title, kind, when, where, with a handle) and their active goals' kinds to bring to it.",
      audiences: ["athlete"],
      input: z.object({}).strict(),
      run: async (_i, ctx) => {
        const athleteId = await self();
        const now = new Date();
        const [events, goals] = await Promise.all([
          scheduling
            .events(
              {
                from: now.toISOString(),
                to: new Date(now.getTime() + 7 * DAY).toISOString(),
                view: "athlete",
              },
              { authData: a },
            )
            .then((r) => r.items)
            .catch(() => []),
          development.athleteGoals({ athleteId }, { authData: a }).catch(() => null),
        ]);
        const next = nextSession(events, now);
        const model = {
          next: next
            ? {
                handle: ctx.handles.add({
                  kind: "session",
                  id: next.event.id,
                  label: next.event.title,
                  at: next.event.startsAt,
                }),
                title: next.event.title,
                kind: next.event.kind,
                startsAt: next.event.startsAt,
                venue: next.event.venue,
              }
            : null,
          bringGoals: goals ? ownGoalFacts(goals, (r) => ctx.handles.add(r)).goals : [],
        };
        return { model, raw: model, records: (next ? 1 : 0) + model.bringGoals.length };
      },
    },
  ];
}
