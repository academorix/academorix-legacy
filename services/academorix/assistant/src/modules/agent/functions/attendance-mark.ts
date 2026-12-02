import { attendance } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { logAiAccess } from "../../assistant/services/ai-access-log.service";
import {
  aiAllowedAthletes,
  AI_CONSENT_MISSING,
} from "../../ai_consent/functions/ai-consent.function";
import { assertConfirmed, writeKey } from "../../chat/services/confirmations.service";
import type { WriteTool } from "../../chat/functions/types.function";
import {
  markKey,
  markLines,
  marksFromSubject,
  marksRefusal,
  marksSubject,
  MARKS_MAX,
  type MarkWanted,
} from "./attendance-mark-rule";
import { record } from "./read.function";
import { MarkInput } from "./role-inputs";
import { auditToolWrite } from "./write-audit.function";

/*
 * The coach's mark_attendance (ACA-2722, plan ai-surface §5), only with `ai.tools.roleSet` and
 * `ai.personas.coach` on and `ai.agent.writeTools` on: WRITE, behind the approval card. The coach
 * names the session (handle from my_schedule) and each athlete (handles from session_details, so
 * only athletes with AI consent can be named) with a status. The card shows every mark by first
 * name; nothing is written unless the coach approves it there. Then each mark goes through
 * attendance's own `markAthlete` AS THE CALLER (it decides who may take the register, the roster
 * and whether the register is still open), one Idempotency-Key per athlete from the approval's
 * key, so a replayed approval writes each mark once. AI consent is checked again at the write.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export const MARK_CONSENT_CHANGED =
  "An athlete's AI consent changed since the card was shown: ask again.";

export function attendanceMarkTools(a: Caller): WriteTool[] {
  async function consented(ids: readonly string[]): Promise<boolean> {
    const allowed = await aiAllowedAthletes([...new Set(ids)], a);
    return ids.every((id) => allowed.has(id));
  }

  return [
    {
      kind: "write",
      name: "mark_attendance",
      description: `Mark attendance for a session the person runs (session handle from my_schedule): up to ${MARKS_MAX} athletes (handles from session_details), each present, late (with minutes late if known), absent or excused. The coach approves every mark on a card first; nothing is marked unless they approve.`,
      audiences: ["coach"],
      input: MarkInput,
      preview: async (i, ctx) => {
        const input = MarkInput.parse(i);
        const session = record(ctx, input.session, "session");
        const wanted: MarkWanted[] = input.marks.map((m) => {
          const child = record(ctx, m.athlete, "athlete");
          return {
            athleteId: child.id,
            firstName: child.label,
            status: m.status,
            minutesLate: m.minutesLate ?? null,
          };
        });
        const refused = marksRefusal(wanted);
        if (refused) throw new Error(refused);
        if (!(await consented(wanted.map((m) => m.athleteId)))) throw new Error(AI_CONSENT_MISSING);
        return {
          preview: {
            title:
              wanted.length === 1
                ? `Mark ${wanted.map((m) => m.firstName).join("")} for ${session.label}?`
                : `Mark ${wanted.length} athletes for ${session.label}?`,
            lines: markLines(wanted),
            amount: null,
          },
          subject: marksSubject(session.id, wanted),
        };
      },
      run: async (confirmed, subject) => {
        const token = assertConfirmed(confirmed, "mark_attendance", subject);
        const approved = marksFromSubject(subject);
        if (!approved) throw new Error("The approved marks could not be read: ask again.");
        const ids = approved.marks.map((m) => m.athleteId);
        // C9, again at the write: a withdrawal between the card and the press stops it.
        if (!(await consented(ids))) throw new Error(MARK_CONSENT_CHANGED);
        const channel = confirmed.binding.channel;
        const key = writeKey(token, channel);
        let marked = 0;
        for (const m of approved.marks) {
          await attendance.markAthlete(
            {
              idempotencyKey: markKey(key, m.athleteId),
              eventId: approved.eventId,
              athleteId: m.athleteId,
              status: m.status,
              ...(m.minutesLate !== null ? { minutesLate: m.minutesLate } : {}),
            },
            { authData: a },
          );
          marked++;
        }
        await logAiAccess(a, ids, "attendance");
        await auditToolWrite(a, {
          tool: "mark_attendance",
          channel,
          key,
          target: { type: "event", id: approved.eventId },
          counts: { marks: marked },
        });
        return { model: { marked }, records: marked };
      },
    },
  ];
}
