import { FORECAST_WINDOW, forecastSessionFill } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Query } from "encore.dev/api";

import { can, tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { EventRow, SessionBookingRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { gate } from "../functions/gate.function";

/*
 * `GET /scheduling/admin/fill-forecast?days=14` (spec 058 E.43): for each upcoming bookable
 * session of a recurring series, the expected bookings from the series' last occurrences
 * (least-squares trend, capped at the seat limit) and whether it is likely to fill. Only the
 * sessions on nodes where the caller has `events.manage`. Counts and session titles only.
 */

export interface SessionFillWire {
  eventId: string;
  title: string;
  startsAt: string;
  capacity: number | null;
  /** Live bookings now. */
  booked: number;
  expectedBooked: number;
  fillPercent: number | null;
  likelyFull: boolean;
  /** Past occurrences the forecast stands on. */
  basedOn: number;
}

const DAY = 86_400_000;
/** History looked at per series: enough weeks for FORECAST_WINDOW weekly occurrences. */
const HISTORY_DAYS = (FORECAST_WINDOW + 4) * 7;

export const sessionFillForecast = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/scheduling/admin/fill-forecast",
  },
  async (req: { days?: Query<"days"> }): Promise<{ sessions: SessionFillWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      const days = Math.min(Math.max(Number(req.days) || 14, 1), 60);
      const now = new Date();
      return withTenant(await getOrm(), a, async (em) => {
        const upcoming = (
          await em.find(
            EventRow,
            {
              bookable: true,
              status: "scheduled",
              seriesId: { $ne: null },
              startsAt: { $gte: now, $lt: new Date(now.getTime() + days * DAY) },
            },
            { filters: { scope: false }, orderBy: { startsAt: "asc" }, limit: 200 },
          )
        ).filter((e) => can(a, "events.manage", e.scopePath));
        if (!upcoming.length) return { sessions: [] };
        const seriesIds = [...new Set(upcoming.map((e) => e.seriesId!))];
        const past = await em.find(
          EventRow,
          {
            seriesId: { $in: seriesIds as never[] },
            status: { $ne: "cancelled" },
            startsAt: { $gte: new Date(now.getTime() - HISTORY_DAYS * DAY), $lt: now },
          },
          { filters: { scope: false }, orderBy: { startsAt: "asc" } },
        );
        const live = await em.find(
          SessionBookingRow,
          {
            eventId: { $in: [...upcoming, ...past].map((e) => e.id) as never[] },
            status: "booked",
          },
          { filters: { scope: false }, fields: ["eventId"] },
        );
        const booked = new Map<string, number>();
        for (const b of live) booked.set(b.eventId, (booked.get(b.eventId) ?? 0) + 1);
        const history = new Map<string, number[]>();
        for (const e of past)
          history.set(e.seriesId!, [...(history.get(e.seriesId!) ?? []), booked.get(e.id) ?? 0]);
        const sessions = upcoming.flatMap((e) => {
          const recent = (history.get(e.seriesId!) ?? []).slice(-FORECAST_WINDOW);
          if (!recent.length) return [];
          const f = forecastSessionFill({ capacity: e.capacity ?? null, recentBooked: recent });
          return [
            {
              eventId: e.id,
              title: e.title,
              startsAt: e.startsAt.toISOString(),
              capacity: e.capacity ?? null,
              booked: booked.get(e.id) ?? 0,
              ...f,
            },
          ];
        });
        return { sessions };
      });
    }),
);
