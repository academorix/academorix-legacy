import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { MarkRow, RegisterRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * L-C1 (ACA-1452): one child's attendance over a season, for video-analysis' season in review reel.
 * Internal (expose: false, no auth): the calling service names the academy, and calls only after it
 * checked that the caller is the child's guardian (or the adult athlete) and that a guardian agreed
 * to the reel. Counts per team only: never a note, a minute late, a register's author or another
 * child. A session counts once its register is confirmed; `attended` is present or late, `total`
 * every mark that is not excused (the rate rule of `athleteAttendance`). The window is the
 * register's day (when it was opened), at most 400 days.
 */

const MAX_WINDOW_MS = 400 * 86_400_000;

export interface SeasonAttendanceWire {
  attended: number;
  total: number;
  /** Attended sessions per team (the team's id; the caller resolves its name). */
  byTeam: { teamId: string; count: number }[];
}

export const athleteSeasonAttendance = api(
  { expose: false, method: "POST", path: "/internal/attendance/athlete-season" },
  async (req: {
    tenantId: string;
    athleteId: string;
    from: string;
    to: string;
  }): Promise<SeasonAttendanceWire> =>
    guard(async () => {
      const from = new Date(req.from);
      const to = new Date(req.to);
      if (
        Number.isNaN(from.getTime()) ||
        Number.isNaN(to.getTime()) ||
        !(from < to) ||
        to.getTime() - from.getTime() > MAX_WINDOW_MS
      )
        throw coded.invalidArgument("attendance_season_window_invalid", "from and to are a window");
      if (!tryFromPublicId("athlete", req.athleteId)) return { attended: 0, total: 0, byTeam: [] };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const marks = await em.find(
          MarkRow,
          { athleteId: req.athleteId },
          { filters: { scope: false } },
        );
        if (!marks.length) return { attended: 0, total: 0, byTeam: [] };
        const regs = await em.find(
          RegisterRow,
          {
            eventId: { $in: [...new Set(marks.map((m) => String(m.eventId)))] },
            state: "confirmed",
            createdAt: { $gte: from, $lt: to },
          },
          { filters: { scope: false } },
        );
        const teamOf = new Map(regs.map((r) => [String(r.eventId), String(r.teamId)]));
        let attended = 0;
        let total = 0;
        const byTeam = new Map<string, number>();
        for (const m of marks) {
          const team = teamOf.get(String(m.eventId));
          if (team === undefined || m.status === "excused") continue;
          total += 1;
          if (m.status === "present" || m.status === "late") {
            attended += 1;
            byTeam.set(team, (byTeam.get(team) ?? 0) + 1);
          }
        }
        return {
          attended,
          total,
          byTeam: [...byTeam]
            .map(([teamId, count]) => ({ teamId, count }))
            .sort((a, b) => b.count - a.count || a.teamId.localeCompare(b.teamId)),
        };
      });
    }),
);
