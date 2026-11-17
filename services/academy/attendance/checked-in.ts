import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { checkedInCounts } from "./checked-in-rule";
import { MarkRow } from "./entities";
import { getOrm } from "./orm";

/*
 * How many athletes are in at each of some sessions (Venue in 3D, L1: the live Venue page's "13 of 14 in"). Counts
 * only, never an athlete: the answer is `{ eventId: number }`. Read as the caller inside the tenant's rules (the scope
 * filter applies, so a caller sees the marks of the places they may see). Internal; facilities is the reader.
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
        const marks = await em.find(MarkRow, {
          eventId: { $in: ids as never[] },
          status: { $in: ["present", "late"] },
        });
        return {
          counts: checkedInCounts(
            marks.map((m) => ({
              eventId: m.eventId as string,
              athleteId: m.athleteId as string,
              status: m.status,
            })),
          ),
        };
      });
    }),
);
