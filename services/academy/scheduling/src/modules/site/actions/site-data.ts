import { recurrenceUntil, SITE_GROUP_FLOOR } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { can, tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";

/** A uuid list as one Postgres array literal for `= ANY(?::uuid[])` (the ORM would expand an array). */
const pgArray = (uuids: readonly string[]): string => `{${uuids.join(",")}}`;

/*
 * What an academy website may show about the training times of the teams and the trial sessions
 * the academy chose, one by one, in its site document (plan sites-builder-2026-11-12 §6, review
 * F1). Weekdays, wall-clock times, instants and a yes/no only: never a session title, venue,
 * notes, coach or anyone booked — the site shows the label the academy typed instead.
 *
 *   siteWeeklySlots / siteTrials   internal, no caller: marketing passes the tenant it resolved from
 *                                  the website host (never client input) and the chosen refs.
 *   siteChoicesAllowed             internal, as the signed-in editor: the trial events that member
 *                                  may read (`teams.view` at the session's team node, review F6).
 */

export interface SiteSlot {
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** `HH:mm`, wall-clock in `timeZone`. */
  start: string;
  end: string;
}

export interface SiteTeamWeek {
  teamRef: string;
  timeZone: string;
  slots: SiteSlot[];
}

export interface SiteTrialFacts {
  ref: string;
  /** Instants (ISO); the caller renders them in the academy's zone. */
  startsAt: string;
  endsAt: string;
  /** Takes bookings now and has a place left (never a count). */
  bookable: boolean;
}

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

const uuidOf = (kind: "team" | "event", ref: string): string | null => {
  try {
    return fromPublicId(kind, ref);
  } catch {
    return null;
  }
};

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * The weekly slots of one series, or none when it isn't a weekly rule that still runs (pure;
 * exported for tests). An `UNTIL` must not have passed; a `COUNT` series runs while its last
 * possible date — the start plus the weeks the count needs (at the rule's `INTERVAL`) plus six days —
 * is still ahead, so it may stay on the site up to six days after its true last session, never
 * less. `startLocal` is `YYYY-MM-DDTHH:mm`; `today` is `YYYY-MM-DD` in the series' zone.
 */
export function weeklySlots(
  s: { rrule: string; startLocal: string; durationMinutes: number },
  today: string,
): SiteSlot[] {
  const rule = s.rrule.toUpperCase();
  if (!/(^|;)FREQ=WEEKLY(;|$)/.test(rule)) return [];
  const until = recurrenceUntil(s.rrule);
  if (until && until < today) return [];
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(s.startLocal);
  if (!m || !Number.isInteger(s.durationMinutes) || s.durationMinutes <= 0) return [];
  const startMin = Number(m[2]) * 60 + Number(m[3]);
  const byday = /(?:^|;)BYDAY=([A-Z,]+)/.exec(rule)?.[1]?.split(",") ?? [];
  const days = [
    ...new Set(
      byday.length
        ? byday.flatMap((d) => {
            const i = DAYS.indexOf(d as (typeof DAYS)[number]);
            return i >= 0 ? [i] : [];
          })
        : [new Date(`${m[1]}T00:00:00Z`).getUTCDay()],
    ),
  ].sort();
  if (!days.length) return [];
  const count = /(?:^|;)COUNT=(\d+)(;|$)/.exec(rule);
  if (/(^|;)COUNT=/.test(rule)) {
    const n = count ? Number(count[1]) : 0;
    if (!(n >= 1)) return [];
    const interval = Math.max(1, Number(/(?:^|;)INTERVAL=(\d+)(;|$)/.exec(rule)?.[1] ?? 1));
    const weeks = Math.ceil(n / days.length);
    const last = new Date(`${m[1]}T00:00:00Z`);
    last.setUTCDate(last.getUTCDate() + (weeks - 1) * 7 * interval + 6);
    if (last.toISOString().slice(0, 10) < today) return [];
  }
  const end = hhmm(startMin + Math.min(s.durationMinutes, 24 * 60 - 1));
  return days.map((weekday) => ({ weekday, start: hhmm(startMin), end }));
}

const todayIn = (zone: string, now: Date) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
};

/** Training slots of the chosen teams: weekly training series only (never private sessions). */
export const siteWeeklySlots = api(
  { expose: false, method: "POST", path: "/internal/scheduling/site-weekly-slots" },
  async (req: { tenantId: string; teamRefs: string[] }): Promise<{ teams: SiteTeamWeek[] }> =>
    guard(async () => {
      const refs = req.teamRefs.slice(0, 50).flatMap((r) => {
        const id = uuidOf("team", r);
        return id ? [{ ref: r, id }] : [];
      });
      if (!refs.length) return { teams: [] };
      const now = new Date();
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<
          {
            team_id: string;
            time_zone: string;
            start_local: string;
            duration_minutes: number;
            rrule: string;
          }[]
        >(
          // A series whose every session was cancelled is over, even though its rule still runs:
          // cancelling "all" from the first session cancels the sessions and leaves the rule, and a
          // visitor must not be shown a weekly time nobody will turn up for (matrix finding B4).
          `SELECT team_id::text AS team_id, time_zone, start_local, duration_minutes, rrule
             FROM series
            WHERE tenant_id = ?::uuid AND kind = 'training' AND team_id = ANY(?::uuid[])
              AND (NOT EXISTS (SELECT 1 FROM events e
                                WHERE e.tenant_id = series.tenant_id AND e.series_id = series.id)
                   OR EXISTS (SELECT 1 FROM events e
                               WHERE e.tenant_id = series.tenant_id AND e.series_id = series.id
                                 AND e.status <> 'cancelled'))`,
          [fromPublicId("tenant", req.tenantId), pgArray(refs.map((r) => r.id))],
        ),
      );
      return {
        teams: refs.map(({ ref, id }) => {
          const mine = rows.filter((r) => r.team_id === id);
          const zone = mine[0]?.time_zone ?? "UTC";
          const slots = mine
            .flatMap((r) =>
              weeklySlots(
                { rrule: r.rrule, startLocal: r.start_local, durationMinutes: r.duration_minutes },
                todayIn(r.time_zone, now),
              ),
            )
            .sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
          return { teamRef: ref, timeZone: zone, slots };
        }),
      };
    }),
);

/** The chosen trial sessions still to come: kind `trial`, scheduled, not started. */
export const siteTrials = api(
  { expose: false, method: "POST", path: "/internal/scheduling/site-trials" },
  async (req: { tenantId: string; refs: string[] }): Promise<{ trials: SiteTrialFacts[] }> =>
    guard(async () => {
      const ids = req.refs.slice(0, 50).flatMap((r) => uuidOf("event", r) ?? []);
      if (!ids.length) return { trials: [] };
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<
          { id: string; starts_at: Date | string; ends_at: Date | string; open: boolean }[]
        >(
          // A trial with fewer places than the group floor never shows whether it is full: the
          // flip from full to bookable would tell that one person cancelled (review L6).
          `SELECT e.id::text AS id, e.starts_at, e.ends_at,
                  (e.bookable AND (e.capacity IS NULL OR e.capacity >= ?) AND (e.capacity IS NULL OR
                    (SELECT count(*) FROM session_bookings b
                      WHERE b.tenant_id = e.tenant_id AND b.event_id = e.id AND b.status = 'booked')
                    < e.capacity)) AS open
             FROM events e
            WHERE e.tenant_id = ?::uuid AND e.id = ANY(?::uuid[])
              AND e.kind = 'trial' AND e.status = 'scheduled' AND e.starts_at > now()
            ORDER BY e.starts_at`,
          [SITE_GROUP_FLOOR, fromPublicId("tenant", req.tenantId), pgArray(ids)],
        ),
      );
      return {
        trials: rows.map((r) => ({
          ref: toPublicId("event", r.id),
          startsAt: new Date(r.starts_at).toISOString(),
          endsAt: new Date(r.ends_at).toISOString(),
          bookable: r.open === true,
        })),
      };
    }),
);

/** Of the trial refs (`evt_…`), those the signed-in caller may read. */
export const siteChoicesAllowed = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/site-choices-allowed" },
  async (req: { refs: string[] }): Promise<{ allowed: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = req.refs.slice(0, 200).flatMap((r) => uuidOf("event", r) ?? []);
      if (!ids.length) return { allowed: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ id: string; scope_path: string }[]>(
          `SELECT id::text AS id, scope_path::text AS scope_path FROM events
            WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[]) AND kind = 'trial'`,
          [fromPublicId("tenant", a.tenantID), pgArray(ids)],
        ),
      );
      const ok = new Set(
        rows
          .filter((r) => can(a, "teams.view", r.scope_path))
          .map((r) => toPublicId("event", r.id)),
      );
      return { allowed: req.refs.filter((r) => ok.has(r)) };
    }),
);
