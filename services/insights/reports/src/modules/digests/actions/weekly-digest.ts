import { formatMoney, utcToLocal } from "@academorix/domain";
import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";
import { development, documents, messaging, people, settings } from "~encore/clients";

import { coversPath } from "../../../../../../lib/relations";
import { CONSOLE, recipientAccess } from "./endpoints";
import { loadStore, ownerSnapshot, type Store } from "../../reports/services/engine";
import { RptPersonRow, RptSettingsRow } from "../../../database/entities/entities";
import { weeklyDigestRequested, type WeeklyDigestRequestedV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { DIGEST_SETTING_KEYS, DIGEST_SETTINGS_PREFIX } from "../functions/weekly-digest-settings";

/*
 * Weekly digests (spec 057 V.42: G2 family, C10 coach, O1 owner), on the academy's
 * `notifications.weeklyDigest.day` at `.at` (default Sunday 18:00 academy time; "off" = none),
 * built from this service's read models over each member's own grants at send time:
 *
 *   staff  (reports.view)  attendance (30 days, change), athletes at risk, sessions next week,
 *                          new sign-ups this week; collections and arrears with reports.finance;
 *                          assessments due on their teams (development, `assessEveryDays`) and
 *                          unread messages (messaging). The preview lists next week's sessions.
 *   family (a guardian     due this week, overdue, forms still to sign (documents), new coach
 *          or a payer)     notes shared this week (development), unread messages (messaging) —
 *                          counts only — and next week's sessions of the children they guard
 *                          (people's active links) or pay for.
 *
 * Branded and delivered by notifications (`weekly-digest-requested`), which skips a member who
 * turned announcement e-mails off — the per-member opt-out. One per member and week (dedupe key).
 * Each other service's counts are optional: if one is down, its lines are left out, not the digest.
 */

const DAY = 86_400_000;
const OPEN = new Set(["issued", "partially_paid", "overdue"]);

type Highlight = WeeklyDigestRequestedV1["highlights"][number];

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

export const DIGEST_DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export interface DigestSchedule {
  /** "off" or a weekday id (`notifications.weeklyDigest.day`). */
  day: string;
  /** HH:MM (`notifications.weeklyDigest.at`); only the hour counts. */
  at: string;
  /** `notifications.weeklyDigest.assessEveryDays`: assessments due after N days (0 = off). */
  assessEveryDays?: number;
}
export const DEFAULT_DIGEST_SCHEDULE: DigestSchedule = {
  day: "sun",
  at: "18:00",
  assessEveryDays: 42,
};

/** Pure: the academy-local moment the weekly digest goes out (its day, that whole hour). */
export function digestDue(
  now: Date,
  timeZone: string,
  schedule: DigestSchedule = DEFAULT_DIGEST_SCHEDULE,
): { due: boolean; localDate: string } {
  const local = utcToLocal(now, timeZone);
  const localDate = local.slice(0, 10);
  const weekday = DIGEST_DAYS[new Date(`${localDate}T12:00:00Z`).getUTCDay()];
  const hour = /^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.at) ? schedule.at.slice(0, 2) : "18";
  return { due: schedule.day === weekday && local.slice(11, 13) === hour, localDate };
}

/**
 * The academy's digest schedule, the default while the Settings Service can't answer. Read with the
 * module prefix `notifications.` (settings takes one segment only) and the three keys picked out.
 */
export async function scheduleFor(tenantId: string): Promise<DigestSchedule> {
  try {
    const { entries } = await settings.tenantValuesInternal({
      tenantId,
      prefix: DIGEST_SETTINGS_PREFIX,
    });
    const v = (k: keyof typeof DIGEST_SETTING_KEYS) =>
      entries.find((x) => x.key === DIGEST_SETTING_KEYS[k])?.value;
    const day = v("day");
    const at = v("at");
    const every = v("assessEveryDays");
    return {
      day: typeof day === "string" ? day : DEFAULT_DIGEST_SCHEDULE.day,
      at: typeof at === "string" ? at : DEFAULT_DIGEST_SCHEDULE.at,
      assessEveryDays: typeof every === "number" ? every : DEFAULT_DIGEST_SCHEDULE.assessEveryDays,
    };
  } catch {
    return DEFAULT_DIGEST_SCHEDULE;
  }
}

const when = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);

const nextWeek = (s: Store, now: Date, teamIds?: ReadonlySet<string>) =>
  s.sessions
    .filter(
      (x) =>
        x.status === "scheduled" &&
        x.startsAt >= now &&
        x.startsAt.getTime() < now.getTime() + 7 * DAY &&
        (!teamIds || teamIds.has(x.teamId)),
    )
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

export interface StaffExtras {
  /** Per team: active placements with no recent assessment (counted for the store's teams). */
  assessmentsDue?: ReadonlyMap<string, number>;
  unread?: number;
}

export interface FamilyExtras {
  formsToSign?: number;
  /** Family-visible coach notes shared on their children this week. */
  coachNotes?: number;
  unread?: number;
}

/** Pure: a staff member's digest over the store their grants cover. */
export function staffDigest(
  s: Store,
  finance: boolean,
  now: Date,
  extras: StaffExtras = {},
): Pick<WeeklyDigestRequestedV1, "highlights" | "preview" | "totalRows"> {
  const snap = ownerSnapshot(s, finance, now);
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString().slice(0, 10);
  const signUps = s.enrollments.filter((e) => e.startedOn >= weekAgo).length;
  const sessions = nextWeek(s, now);
  const highlights: Highlight[] = [
    {
      label: "Attendance (30 days)",
      value:
        snap.attendance.delta === null
          ? pct(snap.attendance.rate30d)
          : `${pct(snap.attendance.rate30d)} (${snap.attendance.delta >= 0 ? "+" : ""}${snap.attendance.delta} pts)`,
      tone: snap.attendance.delta !== null && snap.attendance.delta < 0 ? "warning" : null,
    },
    {
      label: "Athletes at risk",
      value: String(snap.attendance.atRisk),
      tone: snap.attendance.atRisk ? "warning" : null,
    },
    { label: "Sessions next week", value: String(sessions.length), tone: null },
    { label: "New sign-ups this week", value: String(signUps), tone: null },
  ];
  if (snap.collections)
    highlights.push({
      label: "Collected this month",
      value: `${formatMoney(snap.collections.collectedThisMonth)} (${pct(snap.collections.rate)})`,
      tone: null,
    });
  if (snap.arrears && snap.arrears.total.amountMinor > 0)
    highlights.push({
      label: "Overdue",
      value: formatMoney(snap.arrears.total),
      tone: snap.arrears.over60.amountMinor > 0 ? "danger" : "warning",
    });
  if (extras.assessmentsDue) {
    let due = 0;
    for (const [teamId, n] of extras.assessmentsDue) if (s.teams.has(teamId)) due += n;
    if (due) highlights.push({ label: "Assessments due", value: String(due), tone: "warning" });
  }
  if (extras.unread)
    highlights.push({ label: "Unread messages", value: String(extras.unread), tone: "warning" });
  return {
    highlights,
    preview: {
      columns: ["When", "Session", "Venue"],
      rows: sessions.slice(0, 5).map((x) => [when(x.startsAt, s.timeZone), x.title, x.venue]),
    },
    totalRows: sessions.length,
  };
}

/** Pure: a family's digest — their money and their children's next week. */
export function familyDigest(
  s: Store,
  payerUserId: string,
  now: Date,
  guardedIds: readonly string[] = [],
  extras: FamilyExtras = {},
): Pick<WeeklyDigestRequestedV1, "highlights" | "preview" | "totalRows"> | null {
  const { formsToSign = 0, coachNotes = 0, unread = 0 } = extras;
  const mine = s.invoices.filter((i) => i.payerUserId === payerUserId);
  if (!mine.length && !guardedIds.length && !formsToSign && !coachNotes && !unread) return null;
  const today = now.toISOString().slice(0, 10);
  const weekOut = new Date(now.getTime() + 7 * DAY).toISOString().slice(0, 10);
  const open = mine.filter((i) => OPEN.has(i.status) && i.amountDueMinor > 0);
  const sum = (xs: typeof open) => xs.reduce((n, i) => n + i.amountDueMinor, 0);
  const dueSoon = sum(open.filter((i) => i.dueOn >= today && i.dueOn <= weekOut));
  const overdue = sum(open.filter((i) => i.dueOn < today));
  const kids = new Set([...guardedIds, ...mine.flatMap((i) => (i.athleteId ? [i.athleteId] : []))]);
  const teamKids = new Map<string, string[]>();
  for (const e of s.enrollments)
    if (kids.has(e.athleteId) && e.endedOn === null)
      teamKids.set(e.teamId, [...(teamKids.get(e.teamId) ?? []), e.athleteId]);
  const sessions = nextWeek(s, now, new Set(teamKids.keys()));
  const first = (id: string) => s.athletes.get(id)?.name.split(/\s+/)[0] ?? "";
  const highlights: Highlight[] = [
    { label: "Sessions next week", value: String(sessions.length), tone: null },
    {
      label: "Due this week",
      value: formatMoney({ amountMinor: dueSoon, currency: s.currency }),
      tone: dueSoon ? "warning" : null,
    },
  ];
  if (overdue)
    highlights.push({
      label: "Overdue",
      value: formatMoney({ amountMinor: overdue, currency: s.currency }),
      tone: "danger",
    });
  if (formsToSign)
    highlights.push({ label: "Forms to sign", value: String(formsToSign), tone: "warning" });
  if (coachNotes)
    highlights.push({ label: "New notes from coaches", value: String(coachNotes), tone: null });
  if (unread) highlights.push({ label: "Unread messages", value: String(unread), tone: "warning" });
  if (!sessions.length && !dueSoon && !overdue && !formsToSign && !coachNotes && !unread)
    return null;
  return {
    highlights,
    preview: {
      columns: ["When", "Session", "Who"],
      rows: sessions
        .slice(0, 5)
        .map((x) => [
          when(x.startsAt, s.timeZone),
          x.title,
          (teamKids.get(x.teamId) ?? []).map(first).filter(Boolean).join(", "),
        ]),
    },
    totalRows: sessions.length,
  };
}

/** One academy: every member's digest at its scheduled day and hour there (or `force`). */
export async function weeklyDigestsFor(tenantId: string, now: Date, force = false) {
  const orm = await getOrm();
  const schedule = await scheduleFor(tenantId);
  const ctx = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rptSettings = await em.findOne(RptSettingsRow, {});
    const tz = rptSettings?.timeZone ?? "Asia/Dubai";
    const { due, localDate } = digestDue(now, tz, schedule);
    if (!due && !force) return null;
    const rptPeople = (await em.find(RptPersonRow, {})).filter((p) => p.email);
    return { localDate, people: rptPeople, all: await loadStore(em, () => true) };
  });
  if (!ctx) return 0;
  const guarded = new Map<string, string[]>();
  const { links } = await people
    .guardianChildrenInternal({ tenantId })
    .catch(() => ({ links: [] as { userId: string; athleteId: string }[] }));
  for (const l of links) guarded.set(l.userId, [...(guarded.get(l.userId) ?? []), l.athleteId]);
  const { counts } = await documents
    .pendingSignatureCountsInternal({ tenantId })
    .catch(() => ({ counts: [] as { userId: string; pending: number }[] }));
  const toSign = new Map(counts.map((c) => [c.userId, c.pending]));
  const unread = new Map(
    (
      await messaging
        .unreadCountsInternal({ tenantId })
        .catch(() => ({ counts: [] as { userId: string; unread: number }[] }))
    ).counts.map((c) => [c.userId, c.unread]),
  );
  const dev = await development
    .digestCountsInternal({
      tenantId,
      since: new Date(now.getTime() - 7 * DAY).toISOString(),
      assessEveryDays: schedule.assessEveryDays ?? 0,
    })
    .catch(() => ({ notes: [], assessmentsDue: [] }));
  const notes = new Map(dev.notes.map((n) => [n.userId, n.count]));
  const assessmentsDue = new Map(dev.assessmentsDue.map((a) => [a.teamId, a.due]));
  let sent = 0;
  for (const p of ctx.people) {
    const userId = p.userId as string;
    const acc = await recipientAccess(userId, tenantId).catch(() => null);
    let audience: WeeklyDigestRequestedV1["audience"];
    let body: ReturnType<typeof familyDigest>;
    if (acc?.view) {
      audience = "staff";
      const store = await withTenant(orm, { tenantID: tenantId }, (em) =>
        loadStore(em, (path) => coversPath({ grantedPaths: acc.grantedPaths }, path)),
      );
      body = staffDigest(store, acc.finance, now, {
        assessmentsDue,
        unread: unread.get(userId),
      });
    } else {
      audience = "family";
      body = familyDigest(ctx.all, userId, now, guarded.get(userId), {
        formsToSign: toSign.get(userId),
        coachNotes: notes.get(userId),
        unread: unread.get(userId),
      });
    }
    if (!body) continue;
    await weeklyDigestRequested.publish({
      version: 1,
      dedupeKey: `weekly:${userId}:${ctx.localDate}`,
      tenantId,
      audience,
      recipient: { userId, name: p.name, email: p.email },
      title: "Your week ahead",
      scopeLabel: audience === "staff" ? "Your teams" : "Your family",
      periodLabel: `Week of ${ctx.localDate}`,
      ...body,
      url: audience === "staff" ? `${CONSOLE}/reports` : `${CONSOLE}/notifications`,
      occurredAt: now.toISOString(),
    });
    sent++;
  }
  return sent;
}

/** Academies with a reporting setup (ids only; the one cross-academy read here). */
async function digestTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      "SELECT tenant_id::text AS tenant_id FROM rpt_settings",
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export async function runWeeklyDigests(now: Date, force = false): Promise<{ sent: number }> {
  let sent = 0;
  for (const t of await digestTenants())
    try {
      sent += await weeklyDigestsFor(t, now, force);
    } catch (e) {
      error("weekly digest failed for a tenant", {
        tenant: t,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  return { sent };
}

export const runWeeklyDigestsNow = api(
  { expose: false, method: "POST", path: "/internal/reports/weekly-digests/cron" },
  async (): Promise<{ sent: number }> => runWeeklyDigests(new Date()),
);

export const _weeklyDigests = new CronJob("reports-weekly-digests", {
  title: "Weekly digests (academy day + hour, default Sunday 18:00): staff and families",
  every: "1h",
  endpoint: runWeeklyDigestsNow,
});
