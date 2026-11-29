import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { localTimeOf } from "@academorix/domain";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";
import { notifications, settings } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";
import { EventRow, RsvpRow, TeamRow } from "../../../database/entities/entities";
import { loadCalendar } from "../services/model";
import { getOrm } from "../../../database/orm";

/*
 * Coach session reminders and RSVP summaries (spec 057 V.27 / C2). Every 15 minutes, for each
 * scheduled session in the next day, each of its coaches with a sign-in gets:
 *   - a reminder once the session is within their `coach.session.reminderMinutes` (0 = off);
 *   - who is coming (going / not going / no answer) once it is within their `coach.rsvpSummary.at`,
 *     only when athletes were invited.
 * The values are the coach's own (per academy), read through the Settings Service as them.
 * Notifications dedupes on the session and its start, so each goes once — and again if the
 * session moves. No athlete name is in either message.
 */

const MINUTE = 60_000;
/** The longest lead a coach can choose (`coach.rsvpSummary.at` = 1440). */
const SCAN_MINUTES = 24 * 60;
export const REMINDER_KEY = "coach.session.reminderMinutes";
export const SUMMARY_KEY = "coach.rsvpSummary.at";
const DEFAULTS = { reminder: 60, summary: 120 } as const;

/** Pure: an enum id ("60") as minutes; anything else keeps the default. */
export const leadMinutesOf = (v: unknown, dflt: number): number => {
  const n = typeof v === "string" ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= SCAN_MINUTES ? n : dflt;
};

/** Pure: a message with a `minutes` lead is due at `now` for a session starting at `startsAt`. */
export function leadDue(startsAt: Date, minutes: number, now: Date): boolean {
  const lead = startsAt.getTime() - now.getTime();
  return minutes > 0 && lead > 0 && lead <= minutes * MINUTE;
}

/** Pure: RSVP counts (`cancelled` invitations don't count). */
export function rsvpCounts(statuses: readonly string[]) {
  return {
    going: statuses.filter((s) => s === "confirmed").length,
    notGoing: statuses.filter((s) => s === "declined").length,
    noAnswer: statuses.filter((s) => s === "pending").length,
  };
}

async function leadsFor(tenantId: string, userId: string) {
  try {
    const set = await settings.effectiveInternal(
      { scope: "user" },
      { authData: authAs({ tenantID: tenantId, userID: userId, name: "Coach reminders" }) },
    );
    const v = (k: string) => set.entries.find((e) => e.key === k)?.value;
    return {
      reminder: leadMinutesOf(v(REMINDER_KEY), DEFAULTS.reminder),
      summary: leadMinutesOf(v(SUMMARY_KEY), DEFAULTS.summary),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

type Intent = Parameters<typeof notifications.emitIntents>[0]["intents"][number];

/** One academy: the coach reminders and summaries due at `now`. Answers the intents sent. */
export async function remindCoaches(tenantId: string, now: Date): Promise<number> {
  const found = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const all = { filters: { scope: false } } as const;
    const events = (
      await em.find(
        EventRow,
        {
          status: "scheduled",
          startsAt: { $gt: now, $lte: new Date(now.getTime() + SCAN_MINUTES * MINUTE) },
        },
        all,
      )
    ).filter((e) => e.coachStaffIds.length > 0);
    if (!events.length) return null;
    const teams = await em.find(
      TeamRow,
      { id: { $in: [...new Set(events.map((e) => e.teamId as string))] as never[] } },
      all,
    );
    const users = new Map<string, string>();
    for (const t of teams)
      for (const c of t.coaches ?? []) if (c.userId) users.set(c.staffId, c.userId);
    const rsvps = await em.find(RsvpRow, { eventId: { $in: events.map((e) => e.id) } }, all);
    const { timeZone } = await loadCalendar(tenantId);
    return { events, users, rsvps, timeZone };
  });
  if (!found) return 0;
  const leads = new Map<string, { reminder: number; summary: number }>();
  const intents: Intent[] = [];
  for (const e of found.events) {
    const statuses = found.rsvps.filter((r) => r.eventId === e.id).map((r) => r.status);
    const at = e.startsAt.toISOString();
    const base = { eventId: e.id as string, startsAt: at, title: e.title };
    for (const userId of new Set(
      e.coachStaffIds.map((s) => found.users.get(s)).filter((u) => !!u),
    )) {
      const u = userId!;
      if (!leads.has(u)) leads.set(u, await leadsFor(tenantId, u));
      const lead = leads.get(u)!;
      if (leadDue(e.startsAt, lead.reminder, now))
        intents.push({
          category: "schedule",
          kind: "coach_session_reminder",
          dedupeKey: `coach-reminder:${e.id}:${at}`,
          recipientUserId: u,
          title: `Starting soon: ${e.title}`,
          body: `${localTimeOf(e.startsAt, found.timeZone)}${e.venue ? ` · ${e.venue}` : ""}`,
          data: { ...base, ...(e.venue ? { venue: e.venue } : {}) },
        });
      const c = rsvpCounts(statuses);
      if (statuses.some((x) => x !== "cancelled") && leadDue(e.startsAt, lead.summary, now))
        intents.push({
          category: "rsvp",
          kind: "rsvp_summary",
          dedupeKey: `rsvp-summary:${e.id}:${at}`,
          recipientUserId: u,
          title: `Who's coming: ${e.title}`,
          body: `${c.going} going · ${c.notGoing} not going · ${c.noAnswer} no answer`,
          data: { ...base, ...c },
        });
    }
  }
  if (!intents.length) return 0;
  const r = await notifications.emitIntents(
    { intents },
    { authData: authAs({ tenantID: tenantId, name: "Coach reminders" }) },
  );
  return r.delivered;
}

/** Academies with a coached session in the next day (ids only; the one cross-academy read). */
async function tenantsWithCoachedSessions(now: Date): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM events
        WHERE status = 'scheduled' AND cardinality(coach_staff_ids) > 0
          AND starts_at > ? AND starts_at <= ?`,
      [now.toISOString(), new Date(now.getTime() + SCAN_MINUTES * MINUTE).toISOString()],
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export async function runCoachReminders(now: Date): Promise<{ sent: number }> {
  let sent = 0;
  for (const t of await tenantsWithCoachedSessions(now))
    try {
      sent += await remindCoaches(t, now);
    } catch (e) {
      error("coach reminders failed for a tenant", {
        tenant: t,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  return { sent };
}

/** Internal: run the coach reminders due at `at` (tests, and a manual catch-up). */
export const runCoachRemindersAt = api(
  { expose: false, method: "POST", path: "/internal/scheduling/coach-reminders/run" },
  async (req: { at: string }): Promise<{ sent: number }> => runCoachReminders(new Date(req.at)),
);

export const runCoachRemindersNow = api(
  { expose: false, method: "POST", path: "/internal/scheduling/coach-reminders/cron" },
  async (): Promise<{ sent: number }> => runCoachReminders(new Date()),
);

export const _coachReminders = new CronJob("scheduling-coach-reminders", {
  title: "Coach session reminders and RSVP summaries, at each coach's own lead",
  every: "15m",
  endpoint: runCoachRemindersNow,
});
