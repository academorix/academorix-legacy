import { RecordHandle } from "@academorix/domain";
import { attendance, development, messaging, people, studio, tenancy } from "~encore/clients";
import { z } from "zod";

import { withAgentActor } from "../../../../lib/agent-actor";
import type { AuthData } from "../../../../lib/auth-data";
import { aiAllowedAthletes, AI_CONSENT_MISSING } from "../../ai-consent";
import { logAiAccess } from "../../ai-access-log";
import { assertConfirmed, writeKey } from "../../confirmations";
import { boardFacts } from "../studio-boards";
import type { AgentTool, ReadTool, ToolContext } from "../types";
import {
  cleanNote,
  guardianRecipients,
  missedFacts,
  NOTE_MAX,
  NOTE_REFUSED,
  noteSubject,
  noteSubjectOf,
  planFocus,
  teamGoalFacts,
} from "./coach-rule";
import { record } from "./read";
import { auditToolWrite } from "./write-audit";

/*
 * The coach's phase 4 tools (plan ai-full-scope §2, flag `ai.personas.coach`, off everywhere).
 * Every read calls the owning service AS THE CALLER, so a coach reads only their own teams; every
 * athlete appears only with their AI consent (C9), by handle; each read of a child's data writes
 * the family access-log line (ai-access-log.ts). The pure rules are in coach-rule.ts.
 *
 *   team_goals          the team's goals: behind, due soon, recently achieved (kind + progress,
 *                       never the free-text title)
 *   draft_session_plan  what a session should work on (goal kinds behind / due soon) and the
 *                       team's Coach Studio boards by handle, so the answer can end with a
 *                       `studio_proposal` action (the coach applies it in Studio, C11)
 *   missed_sessions     consented athletes with unexcused absences in a row
 *   send_guardian_note  WRITE, behind the approval card: the exact text and how many guardians
 *                       get it; sent through messaging AS THE CALLER after the person's press.
 *                       The AI never reads message text (no inbox, thread or search call here).
 */

type Caller = AuthData & { tenantID: string; userID: string };

const TeamInput = z.object({ team: RecordHandle.optional() }).strict();

async function allowedOf(a: Caller, ids: readonly string[]): Promise<Set<string>> {
  return ids.length ? aiAllowedAthletes([...new Set(ids)], a) : new Set();
}

function teamOf(ctx: ToolContext, handle: string | undefined) {
  return handle ? record(ctx, handle, "team") : null;
}

const goalAthletes = (o: {
  behindGoals: { athleteId: string }[];
  dueSoonGoals: { athleteId: string }[];
  recentlyAchieved: { athleteId: string }[];
}) => [...o.behindGoals, ...o.dueSoonGoals, ...o.recentlyAchieved].map((g) => g.athleteId);

export const NO_GUARDIAN = "None of this athlete's guardians can receive a message from you yet.";
export const RECIPIENTS_CHANGED = "Who would receive this note has changed: ask again.";

export function coachTools(a: Caller, opts: { studio?: boolean } = {}): AgentTool[] {
  const reads: ReadTool[] = [
    {
      kind: "read",
      name: "team_goals",
      description:
        "Development goals of a team the person coaches (team handle from my_teams; without one, every team they cover): counts by status, then goals behind, due soon and recently achieved — the goal's kind, progress percent, pace and due date, each athlete by handle. Athletes without AI consent are only counted.",
      audiences: ["coach"],
      input: TeamInput,
      run: async (i, ctx) => {
        const team = teamOf(ctx, (i as { team?: string }).team);
        const o = await development.teamGoals(team ? { teamId: team.id } : {}, { authData: a });
        const f = teamGoalFacts(o, await allowedOf(a, goalAthletes(o)), (r) => ctx.handles.add(r));
        await logAiAccess(a, f.athleteIds, "goals");
        return { model: f.model, raw: f.model, records: f.records };
      },
    },
    {
      kind: "read",
      name: "draft_session_plan",
      description:
        "Material for a session plan for a team (handle from my_teams): the goal kinds that are behind or due soon with how many athletes each, the requested length, and the team's Coach Studio boards (handles). Write the plan as text; to put it on a board, end with a studio_proposal action on one of these boards. Nothing is changed.",
      audiences: ["coach"],
      input: z
        .object({
          team: RecordHandle,
          minutes: z.number().int().min(20).max(180).optional(),
        })
        .strict(),
      run: async (i, ctx) => {
        const { team: th, minutes } = i as { team: string; minutes?: number };
        const team = record(ctx, th, "team");
        const o = await development.teamGoals({ teamId: team.id }, { authData: a });
        const focus = planFocus(o, await allowedOf(a, goalAthletes(o)));
        const boards = opts.studio
          ? boardFacts(
              (await studio.studioBoards({ teamId: team.id }, { authData: a })).boards,
              (r) => ctx.handles.add(r),
            ).model
          : null;
        const model = {
          team: team.label,
          minutes: minutes ?? 75,
          focus,
          ...(boards ? { boards } : {}),
        };
        return { model, raw: model, records: focus.length };
      },
    },
    {
      kind: "read",
      name: "missed_sessions",
      description:
        "Athletes on the person's teams (or one team, handle from my_teams) who missed sessions in a row without an excuse over the last six weeks: first name, team, how many in a row and in total, each with a handle. Athletes without AI consent are only counted.",
      audiences: ["coach"],
      input: TeamInput,
      run: async (i, ctx) => {
        const team = teamOf(ctx, (i as { team?: string }).team);
        const [{ athletes: missed }, { teams }] = await Promise.all([
          attendance.missedSessions(team ? { teamIds: [team.id] } : {}, { authData: a }),
          tenancy.myTeams({ authData: a }),
        ]);
        const allowed = await allowedOf(
          a,
          missed.map((m) => m.athleteId),
        );
        const kept = missed.filter((m) => allowed.has(m.athleteId));
        const names = kept.length
          ? (
              await people.athleteSummaries(
                { ids: [...new Set(kept.map((m) => m.athleteId))] },
                { authData: a },
              )
            ).athletes
          : [];
        const f = missedFacts(
          missed,
          allowed,
          new Map(names.map((n) => [n.id, n.firstName])),
          new Map(teams.map((t) => [t.team.id, t.team.name])),
          (r) => ctx.handles.add(r),
        );
        await logAiAccess(a, f.athleteIds, "attendance");
        return { model: f.model, raw: f.model, records: f.athleteIds.length };
      },
    },
  ];

  const NoteInput = z
    .object({
      athlete: RecordHandle,
      text: z.string().trim().min(1).max(NOTE_MAX),
    })
    .strict();
  type NoteInput = z.infer<typeof NoteInput>;

  /** The child's guardians the caller may message (messaging decides who is a contact). */
  async function recipients(athleteId: string): Promise<string[]> {
    const { contacts } = await messaging.messageContacts({}, { authData: a });
    return guardianRecipients(contacts, athleteId);
  }

  async function consented(athleteId: string) {
    if (!(await allowedOf(a, [athleteId])).has(athleteId)) throw new Error(AI_CONSENT_MISSING);
  }

  const note: AgentTool = {
    kind: "write",
    name: "send_guardian_note",
    description:
      "Send a short note (plain text, one paragraph, no health details) to an athlete's guardians (athlete handle), for example after missed sessions. The person sees the exact text and how many guardians get it on an approval card; nothing is sent unless they approve.",
    audiences: ["coach"],
    input: NoteInput,
    preview: async (i, ctx) => {
      const input = i as NoteInput;
      const child = record(ctx, input.athlete, "athlete");
      await consented(child.id);
      const text = cleanNote(input.text);
      if (!text) throw new Error(NOTE_REFUSED);
      const userIds = await recipients(child.id);
      if (!userIds.length) throw new Error(NO_GUARDIAN);
      const plan = await messaging.previewThread({ userIds }, { authData: a });
      if (!plan.ok) throw new Error(plan.reason ?? NO_GUARDIAN);
      const n = userIds.length;
      return {
        preview: {
          title: `Send this note to ${child.label}'s guardians?`,
          lines: [text, n === 1 ? "1 guardian will get it." : `${n} guardians will get it.`],
          amount: null,
        },
        subject: { ...noteSubjectOf(child.id, userIds, text), firstName: child.label },
      };
    },
    run: async (confirmed, subject) => {
      const token = assertConfirmed(confirmed, "send_guardian_note", subject);
      const channel = confirmed.binding.channel;
      const athleteId = String(subject.athleteId);
      const userIds = (subject.userIds as string[]).map(String);
      await consented(athleteId); // C9, again at the write
      const now = await recipients(athleteId);
      if (now.join(",") !== [...userIds].sort().join(",")) throw new Error(RECIPIENTS_CHANGED);
      const key = writeKey(token, channel);
      // The write is the assistant's, made for the member with the member's own rights.
      const agent = withAgentActor(a, "send_guardian_note");
      const t = await messaging.startThread(
        {
          idempotencyKey: key,
          subject: noteSubject(String(subject.firstName)),
          userIds,
          athleteId,
          body: String(subject.text),
        },
        { authData: agent },
      );
      await auditToolWrite(a, {
        tool: "send_guardian_note",
        channel,
        key,
        target: { type: "message_thread", id: t.id, athleteId },
        counts: { recipients: userIds.length },
      });
      return { model: { sent: true, recipients: userIds.length }, records: 1 };
    },
  };

  return [...reads, note];
}
