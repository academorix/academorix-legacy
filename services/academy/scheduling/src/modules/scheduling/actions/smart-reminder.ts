import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";
import { settings } from "~encore/clients";

import { EventRow, RsvpRow, SeriesRow, type Event } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { publishSessionChanges } from "../services/publish";

/*
 * Smart RSVP reminder (spec 057 V.41 / G1). Every 15 minutes, a session starting within its
 * reminder lead gets one automatic reminder — a series' own `rsvp.reminderHoursBefore` (null or
 * RSVP not required = never), a one-off session's the academy's `rsvp.smartReminder.hoursBefore`
 * (default 24 h; 0 = off). It goes only to the athletes still pending who usually come: "going" on at least 2 of their last
 * 3 invitations to the same team. Everyone else is left alone (no nagging the occasional
 * attendee). A session is reminded at most once (`auto_reminded_at`), never inside its last
 * hour, and not when a coach chased it in the last 24 h. The reminder rides the existing
 * `rsvp_reminder` session change, so notifications, quiet hours and preferences apply as for a
 * coach's chase.
 */

export const SMART_REMINDER_KEY = "rsvp.smartReminder.hoursBefore";
export const SMART_REMINDER_DEFAULT_HOURS = 24;
/** The academy setting's ceiling. */
export const SMART_REMINDER_MAX_HOURS = 48;
/** How far ahead the global scan looks (invitations open at most a week before). */
const SCAN_HOURS = 7 * 24;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Past sessions of the team read per athlete when deciding who "usually comes". */
const HISTORY_SESSIONS = 30;

/** A stored value that isn't a whole number of hours in range keeps the default. */
export const reminderHoursOf = (v: unknown): number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= SMART_REMINDER_MAX_HOURS
    ? (v as number)
    : SMART_REMINDER_DEFAULT_HOURS;

/**
 * Pure: the pending athletes who usually come — "going" (`confirmed`) on at least 2 of their last
 * 3 invitations (newest first, any answer or none). Fewer than 2 past invitations = not regular.
 */
export function regularAttendees(
  pending: readonly string[],
  history: readonly { athleteId: string; status: string; startsAt: Date }[],
): string[] {
  return pending.filter((id) => {
    const last3 = history
      .filter((h) => h.athleteId === id)
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
      .slice(0, 3);
    return last3.filter((h) => h.status === "confirmed").length >= 2;
  });
}

/** Pure: a session is due for its one automatic reminder at `now`. */
export function reminderDue(
  e: Pick<Event, "status" | "startsAt" | "lastChasedAt"> & { autoRemindedAt?: Date | null },
  hours: number,
  now: Date,
): boolean {
  if (hours <= 0 || e.status !== "scheduled" || e.autoRemindedAt) return false;
  const lead = e.startsAt.getTime() - now.getTime();
  if (lead <= HOUR || lead > hours * HOUR) return false;
  return !(e.lastChasedAt && now.getTime() - e.lastChasedAt.getTime() < DAY);
}

async function hoursFor(tenantId: string): Promise<number> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "rsvp." });
    return reminderHoursOf(entries.find((x) => x.key === SMART_REMINDER_KEY)?.value);
  } catch {
    return SMART_REMINDER_DEFAULT_HOURS;
  }
}

/** Pure: a session's reminder lead in hours — its series' RSVP settings, else the academy's. */
export function leadHours(
  series: { rsvp: { required: boolean; reminderHoursBefore: number | null } } | null,
  academyHours: number,
): number {
  if (!series) return academyHours;
  return series.rsvp.required ? Math.max(0, series.rsvp.reminderHoursBefore ?? 0) : 0;
}

/** One academy: remind the regulars of every due session. Answers the reminders sent. */
export async function remindTenant(tenantId: string, now: Date): Promise<number> {
  const academyHours = await hoursFor(tenantId);
  const due = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const all = { filters: { scope: false } } as const;
    const events = await em.find(
      EventRow,
      {
        status: "scheduled",
        autoRemindedAt: null,
        startsAt: {
          $gt: new Date(now.getTime() + HOUR),
          $lte: new Date(now.getTime() + SCAN_HOURS * HOUR),
        },
      },
      all,
    );
    const seriesIds = [
      ...new Set(events.map((e) => e.seriesId as string | null).filter((x) => !!x)),
    ];
    const series = new Map(
      (seriesIds.length
        ? await em.find(SeriesRow, { id: { $in: seriesIds as never[] } }, all)
        : []
      ).map((x) => [x.id as string, x]),
    );
    const out: { e: Event; athleteIds: string[] }[] = [];
    for (const e of events) {
      const hours = leadHours(
        e.seriesId ? (series.get(e.seriesId as string) ?? null) : null,
        academyHours,
      );
      if (!reminderDue(e, hours, now)) continue;
      e.autoRemindedAt = now;
      const pending = (
        await em.find(RsvpRow, { eventId: e.id as never, status: "pending" }, all)
      ).map((r) => r.athleteId as string);
      if (!pending.length) continue;
      const past = await em.find(
        EventRow,
        { teamId: e.teamId, startsAt: { $lt: now }, status: { $ne: "cancelled" } },
        { ...all, orderBy: { startsAt: "desc" }, limit: HISTORY_SESSIONS },
      );
      const startsAt = new Map(past.map((p) => [p.id as string, p.startsAt]));
      const rows = past.length
        ? await em.find(
            RsvpRow,
            { eventId: { $in: past.map((p) => p.id) }, athleteId: { $in: pending as never[] } },
            all,
          )
        : [];
      const regulars = regularAttendees(
        pending,
        rows.map((r) => ({
          athleteId: r.athleteId as string,
          status: r.status,
          startsAt: startsAt.get(r.eventId as string)!,
        })),
      );
      if (regulars.length) out.push({ e, athleteIds: regulars });
    }
    await em.flush();
    return out;
  });
  for (const d of due)
    await publishSessionChanges(tenantId, "rsvp_reminder", [d.e], {
      athleteIds: () => d.athleteIds,
    });
  return due.length;
}

/** Academies with a session that may be due (ids only; the one cross-academy read here). */
async function tenantsWithDueSessions(now: Date): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM events
        WHERE status = 'scheduled' AND auto_reminded_at IS NULL
          AND starts_at > ? AND starts_at <= ?`,
      [
        new Date(now.getTime() + HOUR).toISOString(),
        new Date(now.getTime() + SCAN_HOURS * HOUR).toISOString(),
      ],
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export async function runSmartReminders(now: Date): Promise<{ reminded: number }> {
  let reminded = 0;
  for (const t of await tenantsWithDueSessions(now))
    try {
      reminded += await remindTenant(t, now);
    } catch (e) {
      error("smart rsvp reminder failed for a tenant", {
        tenant: t,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  return { reminded };
}

/** Internal: run the reminders due at `at` (tests, and a manual catch-up). */
export const runSmartRemindersAt = api(
  { expose: false, method: "POST", path: "/internal/scheduling/rsvp-reminders/run" },
  async (req: { at: string }): Promise<{ reminded: number }> => runSmartReminders(new Date(req.at)),
);

export const runSmartRemindersNow = api(
  { expose: false, method: "POST", path: "/internal/scheduling/rsvp-reminders/cron" },
  async (): Promise<{ reminded: number }> => runSmartReminders(new Date()),
);

export const _smartRsvpReminders = new CronJob("scheduling-smart-rsvp-reminders", {
  title: "Smart RSVP reminder: regular attendees who haven't answered, once per session",
  every: "15m",
  endpoint: runSmartRemindersNow,
});
