// Academorix file contract:
// Purpose: missed action, part of the attendance module.
// Boundary: what missed.action declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import { allowedOn } from "../../../../../../lib/relations";
import { missedOf, type MissedAthleteWire } from "../functions/missed-rule.function";
import { MarkRow, RegisterRow } from "../../../../entities";
import { getOrm } from "../../../../orm";

/*
 * Missed sessions for Academorix AI (plan ai-full-scope §2, phase 4 coach `missed_sessions`):
 * the athletes on the caller's teams whose trailing run of unexcused absences is at least
 * `minStreak`, over confirmed registers of the last `days`. Read AS THE CALLER: only registers on
 * a node where they hold `attendance.view` (or coach the team) count, exactly like the register
 * list. Ids and counts only, never a note or a reason; the assistant filters by AI consent before
 * anything reaches a model.
 */

const DAYS_MAX = 90;
const REGISTERS_MAX = 400;

export const missedSessions = api(
  { expose: false, auth: true, method: "POST", path: "/internal/attendance/missed" },
  async (req: {
    teamIds?: string[];
    days?: number;
    minStreak?: number;
  }): Promise<{ athletes: MissedAthleteWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const days = Math.min(Math.max(1, Math.trunc(req.days ?? 42)), DAYS_MAX);
      const minStreak = Math.min(Math.max(1, Math.trunc(req.minStreak ?? 2)), 20);
      const teamIds = req.teamIds ? [...new Set(req.teamIds)] : null;
      if (teamIds && teamIds.some((id) => !tryFromPublicId("team", id)))
        throw coded.invalidArgument("attendance_unknown_team", "unknown team");
      return withTenant(await getOrm(), a, async (em) => {
        const regs = await em.find(
          RegisterRow,
          {
            state: "confirmed",
            createdAt: { $gte: new Date(Date.now() - days * 86_400_000) },
            ...(teamIds ? { teamId: { $in: teamIds as never[] } } : {}),
          },
          { orderBy: { createdAt: "desc" }, limit: REGISTERS_MAX, filters: { scope: false } },
        );
        const seen = regs.filter((r) =>
          allowedOn(a, "attendance.view", {
            type: "event",
            id: r.eventId,
            scopePath: r.scopePath,
            ownerIds: [r.teamId],
          }),
        );
        if (!seen.length) return { athletes: [] };
        const marks = await em.find(
          MarkRow,
          { eventId: { $in: seen.map((r) => r.eventId) as never[] } },
          { filters: { scope: false } },
        );
        return {
          athletes: missedOf(
            seen.map((r) => ({ eventId: r.eventId as string, teamId: r.teamId as string })),
            marks.map((m) => ({
              eventId: m.eventId as string,
              athleteId: m.athleteId as string,
              status: m.status,
            })),
            minStreak,
          ),
        };
      });
    }),
);
