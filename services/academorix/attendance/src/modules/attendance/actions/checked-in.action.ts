import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { allowedOn } from "#lib/relations";
import { checkedInAthletes, checkedInCounts } from "../functions/checked-in-rule.function";
import { MarkRow, RegisterRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * How many athletes are observed in at each of some sessions (Venue in 3D, L1: the live Venue page's "13 of 14 in").
 * Counts only, never an athlete: the answer is `{ eventId: number }`. Internal; facilities is the reader and forwards
 * the caller's AuthData.
 *
 * Who is the gate: this service, not facilities. Like `missed.ts`, a session is counted only for a caller who holds
 * `attendance.view` or `attendance.take` on the session's node (or coaches its team), the register's own read rule;
 * for any other session the caller gets nothing, exactly as for a session that does not exist. Holding
 * `facilities.view` is not enough.
 *
 * A session missing from the answer is UNKNOWN, never zero: it has no register, no observed mark (a pre-filled
 * register is not an arrival, see `checked-in-rule.ts`), or the caller may not see it. Readers must not show 0 for it.
 */

const EVENTS_MAX = 200;

export const checkedInCountsFor = api(
  { expose: false, auth: true, method: "POST", path: "/internal/attendance/checked-in" },
  async (req: { eventIds: string[] }): Promise<{ counts: Record<string, number> }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.eventIds ?? [])];
      if (ids.length > EVENTS_MAX)
        throw coded.invalidArgument("attendance_too_many_events", `at most ${EVENTS_MAX} sessions`);
      if (ids.some((id) => !tryFromPublicId("event", id)))
        throw coded.invalidArgument("attendance_unknown_event", "unknown session");
      if (!ids.length) return { counts: {} };
      return withTenant(await getOrm(), a, async (em) => {
        const regs = await em.find(
          RegisterRow,
          { eventId: { $in: ids as never[] } },
          { filters: { scope: false } },
        );
        // The register's own read rule (`access().view` in api.ts): take or view, on the node, or the team's coach.
        const seen = regs.filter((r) => {
          const obj = {
            type: "event",
            id: r.eventId,
            scopePath: r.scopePath,
            ownerIds: [r.teamId],
          };
          return allowedOn(a, "attendance.take", obj) || allowedOn(a, "attendance.view", obj);
        });
        if (!seen.length) return { counts: {} };
        const marks = await em.find(
          MarkRow,
          { eventId: { $in: seen.map((r) => r.eventId) as never[] } },
          { filters: { scope: false } },
        );
        return {
          counts: checkedInCounts(
            marks.map((m) => ({
              eventId: m.eventId as string,
              athleteId: m.athleteId as string,
              status: m.status,
              observedAt: m.observedAt ?? null,
            })),
          ),
        };
      });
    }),
);

/**
 * Venue cameras (ACA-2830): the athletes observed in at one session, for the automatic consent gate in facilities,
 * which then asks safety for each one's filming consent. Ids only: never a name or a mark's status. `known: false`
 * when the session has no observed mark yet (the gate then holds recording: unknown is never "nobody").
 *
 * Who is the gate: internal only (`expose: false`). The caller is facilities' camera gate, acting for the academy
 * itself (a scheduled job or a consent / check-in event, with a server-built caller and no person behind it); the
 * tenant comes from that caller, so one academy's sessions are never read for another. Members never reach it.
 */
export const checkedInAthletesFor = api(
  { expose: false, auth: true, method: "POST", path: "/internal/attendance/checked-in-athletes" },
  async (req: { eventId: string }): Promise<{ known: boolean; athleteIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!tryFromPublicId("event", req.eventId))
        throw coded.invalidArgument("attendance_unknown_event", "unknown session");
      return withTenant(await getOrm(), a, async (em) => {
        const marks = await em.find(
          MarkRow,
          { eventId: req.eventId },
          { filters: { scope: false } },
        );
        const ids = checkedInAthletes(
          marks.map((m) => ({
            eventId: String(m.eventId),
            athleteId: String(m.athleteId),
            status: m.status,
            observedAt: m.observedAt ?? null,
          })),
          req.eventId,
        );
        return ids === null ? { known: false, athleteIds: [] } : { known: true, athleteIds: ids };
      });
    }),
);
