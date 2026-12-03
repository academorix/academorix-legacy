import {
  CATEGORY_INFO,
  CHANNEL_INFO,
  describeAudience,
  inFolder,
  isLockedCell,
  NEEDS_YOU_KEYS,
  needsYou,
  needsYouDeadline,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_MODULES,
  NOTIFICATION_CHANNELS,
  notificationCategoryOffered,
  parseClock,
  parseIsoDateTime,
  type AnnouncementPersona,
  type InboxFolder,
  type NotificationCategory,
  type NotificationCategoryModule,
  type NotificationChannel,
  type NotificationIntent,
  type Preference,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";
import { config, iam, identity, people, scheduling, settings, tenancy } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireStepUpFor } from "#lib/step-up-policy";
import { readOnlyError, suspendedError } from "#lib/read-only";
import { legacyOpen, movedHint } from "#lib/legacy-window";
import { recordAudit } from "../functions/audit-publish.function";
import { heartbeats, idempotencyStore } from "../../../infra/cache";
import {
  announcementProgress,
  recordAnnouncement,
  runDeliveryCycle,
  startFanOut,
  type AnnouncementProgress,
} from "../listeners/announcement-fanout.listener";
import { recordAnnouncementReads } from "./engagement.action";
import {
  academyOf,
  academyZone,
  channelAvailability,
  defaultsFrom,
  FALLBACK_CHANNELS,
  dispatchDue,
  forEachTenant,
  isLostPlaceholder,
  loadDefaults,
  preferenceOf,
  recipientLocale,
  rememberTenant,
  sendDigests,
  type AcademyDefaults,
  type FallbackChannel,
} from "../services/core.service";
import {
  AnnouncementRow,
  DeliveryRow,
  NotificationRow,
  PushDeviceRow,
  type DeliveryE,
  type NotificationE,
} from "../../../database/entities/entities";
import { deliverIntents } from "../services/fanout.service";
import { stepUpReaders } from "../services/step-up-readers.service";
import { getOrm } from "../../../database/orm";
import { announce, memberChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../live/src/infra/topics";
import {
  ANNOUNCEMENT_PERSONA_LABELS,
  NOTIFICATION_TEMPLATES,
} from "../functions/templates.function";
import {
  templateStatus,
  type TemplateReadiness,
} from "../../whatsapp/actions/whatsapp-templates.action";
import { isWebPushToken, parseWebPushToken } from "../functions/web-push.function";
import { gate } from "./gate";

/*
 * Inbox, preferences, push devices, academy defaults, announcements, the delivery log — plus the
 * internal `emitIntent` other services call for intents that are not events (safety, identity).
 * Every module answer here (the announcements gate and the notification categories' modules) is
 * the shared gate's (./gate.ts, makeModuleGate; ACA-2630, ACA-2890), never a private read.
 */

type Caller = AuthData & { tenantID: string };
type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const me = (): Caller => tenantCaller();
const read = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), a, fn);
const rootOf = (a: Caller) => a.grantedPaths[0]?.split(".")[0] ?? "unknown";

/** Display names of academy members (identity; names only, never stored here). */
async function namesOf(ids: readonly string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))].slice(0, 500);
  if (uniq.length === 0) return new Map();
  try {
    const r = await identity.contacts({ userIds: uniq });
    return new Map(r.contacts.map((c) => [c.userId, c.name]));
  } catch {
    return new Map();
  }
}

/** Guardians: the children per-child preferences apply to (people's relationships + names). */
async function childrenOf(): Promise<{ athleteId: string; name: string }[]> {
  try {
    const rel = await people.relationships();
    if (rel.childIds.length === 0) return [];
    const r = await people.athleteSummaries({ ids: rel.childIds });
    return r.athletes.map((x) => ({ athleteId: x.id, name: `${x.firstName} ${x.lastName}` }));
  } catch {
    return [];
  }
}

// --- inbox -----------------------------------------------------------------------------------------

export interface NotificationWire {
  id: string;
  recipientUserId: string;
  category: string;
  kind: string;
  title: string;
  body: string;
  athleteId: string | null;
  createdAt: string;
  readAt: string | null;
  archivedAt: string | null;
  mandatory: boolean;
  deepLink: { mobile: string; console: string } | null;
  actions: { kind: string; label: string; navigates: boolean }[];
  actedWith: string | null;
  /** Waits on the reader (R1-08 "Needs you"): derived from the kind (`NEEDS_YOU` in domain). */
  needsYou: boolean;
  /** The time limit of a needs-you notice whose kind has one (ISO time), else null. */
  deadline: string | null;
  data: Record<string, string | number | boolean | null>;
  /**
   * "Let AI draft this" (plan ai-full-scope §5): present only while `ai.hints` is on and the
   * reader keeps "Suggest AI on tasks" on; attached at delivery only when the assistant allowed it.
   */
  ai: { kind: string; capability: string; recordRef: string | null } | null;
}

/**
 * Whether the reader sees the hints their inbox items carry: `ai.hints` on for them and their own
 * "Suggest AI on tasks" not switched off. Read only when a row carries one.
 */
async function inboxHintsShown(): Promise<boolean> {
  try {
    if (!(await config.capabilityFlag({ key: "ai.hints" })).on) return false;
    const { entries } = await settings.userValuesInternal({ keys: ["ai.hints.suggest"] });
    return entries[0]?.value !== false;
  } catch {
    return false;
  }
}

/**
 * A notice on the wire. `zone` is the academy's time zone: a deadline given as a bare day ends at
 * the end of that day there, not in UTC (FU-NR04-1).
 */
const noteWire = (n: NotificationE, hints = false, zone = "UTC"): NotificationWire => ({
  id: n.id,
  recipientUserId: n.recipientUserId,
  category: n.category,
  kind: n.kind,
  title: n.title,
  body: n.body,
  athleteId: n.athleteId ?? null,
  createdAt: n.createdAt.toISOString(),
  readAt: n.readAt?.toISOString() ?? null,
  archivedAt: n.archivedAt?.toISOString() ?? null,
  mandatory: n.mandatory,
  deepLink: n.deepLink ?? null,
  actions: n.actions,
  actedWith: n.actedWith ?? null,
  needsYou: needsYou(n.category, n.kind),
  deadline: needsYouDeadline(n.category, n.kind, n.data, zone),
  data: n.data,
  ai: hints && n.ai ? n.ai : null,
});

export interface NotificationCountsWire {
  unread: number;
  read: number;
  archived: number;
  unreadByCategory: Record<string, number>;
  /**
   * Notices waiting on the caller in the active academy: a needs-you kind not yet archived and
   * not yet answered by an inline action. The only count the console's Activity badge shows.
   */
  needsYou: number;
}

/**
 * While the academy is suspended its inbox shows the child-safety notices only (owner decision
 * 2026-11-14: a suspended academy keeps its safety acts): the `safeguarding` category (emergency
 * alerts, pickup and incident notices, concerns) and staff's incident notice. Never message
 * previews, billing, marketing or anything else.
 */
const SUSPENDED_STAFF_KINDS = ["incident_reported_staff"];
const SUSPENDED_SQL = `(category = 'safeguarding' OR (category = 'staff' AND kind = ANY(?::text[])))`;
const suspendedFilter = () => ({
  $or: [{ category: "safeguarding" }, { category: "staff", kind: { $in: SUSPENDED_STAFF_KINDS } }],
});
const isSuspended = (a: { tenantStatus?: string }) => a.tenantStatus === "suspended";
/** One of the notices a suspended academy's inbox shows (SUSPENDED_SQL, row by row). */
const isSafetyNotice = (n: { category: string; kind: string }) =>
  n.category === "safeguarding" ||
  (n.category === "staff" && SUSPENDED_STAFF_KINDS.includes(n.kind));

/** The console's Updates tab keeps news this long; it is never counted. */
const UPDATES_KEPT_DAYS = 30;

async function counts(
  em: EntityManager,
  userId: string,
  tenantUuid: string,
  suspended = false,
): Promise<NotificationCountsWire> {
  const rows = await em.execute<
    { category: string; unread: string; read: string; archived: string; needs_you: string }[]
  >(
    `SELECT category,
            COUNT(*) FILTER (WHERE archived_at IS NULL AND acted_with IS NULL
                               AND category || '.' || kind = ANY(?::text[]))::text AS needs_you,
            COUNT(*) FILTER (WHERE archived_at IS NULL AND read_at IS NULL)::text AS unread,
            COUNT(*) FILTER (WHERE archived_at IS NULL AND read_at IS NOT NULL)::text AS read,
            COUNT(*) FILTER (WHERE archived_at IS NOT NULL)::text AS archived
       FROM notifications WHERE tenant_id = ?::uuid AND recipient_user_id = ? AND in_inbox
        ${suspended ? `AND ${SUSPENDED_SQL}` : ""} GROUP BY category`,
    suspended
      ? [
          `{${NEEDS_YOU_KEYS.join(",")}}`,
          tenantUuid,
          fromPublicId("user", userId),
          `{${SUSPENDED_STAFF_KINDS.join(",")}}`,
        ]
      : [`{${NEEDS_YOU_KEYS.join(",")}}`, tenantUuid, fromPublicId("user", userId)],
  );
  const by = Object.fromEntries(NOTIFICATION_CATEGORIES.map((c) => [c, 0])) as Record<
    string,
    number
  >;
  let unread = 0;
  let readN = 0;
  let archived = 0;
  let needs = 0;
  for (const r of rows) {
    by[r.category] = Number(r.unread);
    unread += Number(r.unread);
    readN += Number(r.read);
    archived += Number(r.archived);
    needs += Number(r.needs_you);
  }
  return { unread, read: readN, archived, unreadByCategory: by, needsYou: needs };
}

/** `GET /notifications` — the caller's inbox (All / Unread / Read / Archived), newest first. */
export const notifications = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/notifications",
  },
  async (req: {
    folder?: Query<"folder">;
    category?: Query<"category">;
    /** `needs-you`: waiting on the caller (unanswered); `updates`: everything else. */
    tab?: Query<"tab">;
    athleteId?: Query<"athleteId">;
    cursor?: Query<"cursor">;
    limit?: Query<number, "limit">;
  }): Promise<{
    items: NotificationWire[];
    nextCursor: string | null;
    counts: NotificationCountsWire;
  }> =>
    guard(async () => {
      const a = me();
      const folder = (req.folder ?? "all") as InboxFolder;
      const limit = Math.max(1, Math.min(100, req.limit ?? 50));
      return read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const where: Record<string, unknown> = { recipientUserId: a.userID, inInbox: true };
        if (req.category) where.category = req.category;
        // Suspended: the child-safety notices only (see SUSPENDED_SQL).
        if (isSuspended(a)) Object.assign(where, suspendedFilter());
        if (req.tab !== undefined && req.tab !== "needs-you" && req.tab !== "updates")
          throw coded.invalidArgument(
            "notifications_unknown_tab",
            'tab must be "needs-you" or "updates"',
          );
        if (req.tab) {
          const byCategory = new Map<string, string[]>();
          for (const key of NEEDS_YOU_KEYS) {
            const [c, k] = key.split(".") as [string, string];
            byCategory.set(c, [...(byCategory.get(c) ?? []), k]);
          }
          const pending = {
            $or: [...byCategory].map(([category, kinds]) => ({ category, kind: { $in: kinds } })),
          };
          const waiting = { $and: [pending, { actedWith: null }] };
          if (req.tab === "needs-you") where.$and = waiting.$and;
          else {
            // Updates: everything not waiting on the caller, kept 30 days.
            where.$not = waiting;
            where.createdAt = { $gte: new Date(Date.now() - UPDATES_KEPT_DAYS * 86_400_000) };
          }
        }
        if (req.athleteId) where.athleteId = req.athleteId;
        if (req.cursor)
          where.createdAt = {
            ...(where.createdAt as object | undefined),
            $lt: new Date(parseIsoDateTime(req.cursor, "cursor")),
          };
        const rows = (
          await em.find(NotificationRow, where, {
            orderBy: { createdAt: "desc" },
            limit: limit * 3 + 1,
          })
        ).filter((n) =>
          inFolder(
            {
              readAt: n.readAt?.toISOString() ?? null,
              archivedAt: n.archivedAt?.toISOString() ?? null,
            },
            folder,
          ),
        );
        const page = rows.slice(0, limit);
        const hints = page.some((n) => !!n.ai) && (await inboxHintsShown());
        // The academy's zone, read once, only when a notice on the page can carry a deadline.
        const zone = page.some((n) => needsYou(n.category, n.kind))
          ? await academyZone(a.tenantID)
          : "UTC";
        return {
          items: page.map((n) => noteWire(n, hints, zone)),
          nextCursor: rows.length > limit ? page.at(-1)!.createdAt.toISOString() : null,
          counts: await counts(em, a.userID, tenantUuid, isSuspended(a)),
        };
      });
    }),
);

/** `GET /notifications/counts` — for the bell. */
export const notificationCounts = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/notifications/counts",
  },
  async (): Promise<NotificationCountsWire> =>
    guard(async () => {
      const a = me();
      return read(a, (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        return counts(em, a.userID, tenantUuid, isSuspended(a));
      });
    }),
);

/**
 * `POST /notifications/mark` — read / unread / archive / unarchive (ids or "all"). Own rows only.
 * Tagged `safety-always` so an emergency or safeguarding notice can be marked while the academy is
 * read-only or suspended; then only the child-safety notices the suspended inbox shows are
 * marked: "all" marks those, and a named id outside them gets the guard's own refusal.
 */
export const markNotifications = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-always"],
    auth: true,
    method: "POST",
    path: "/notifications/mark",
  },
  async (
    req: Idem & { ids: string[] | "all"; action: "read" | "unread" | "archive" | "unarchive" },
  ): Promise<{ updated: number }> =>
    guard(async () => {
      const a = me();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "markNotifications",
          key: req.idempotencyKey,
        },
        () =>
          read(a, async (em) => {
            const where: Record<string, unknown> = { recipientUserId: a.userID };
            if (req.ids !== "all") where.id = { $in: req.ids };
            let rows = await em.find(NotificationRow, where);
            // A paused academy: the child-safety notices only (the tag opened the endpoint).
            if (isSuspended(a) || a.tenantReadOnly === true) {
              if (req.ids !== "all" && rows.some((n) => !isSafetyNotice(n)))
                throw isSuspended(a) ? suspendedError() : readOnlyError();
              rows = rows.filter(isSafetyNotice);
            }
            const now = new Date();
            for (const n of rows) {
              if (req.action === "read") n.readAt ??= now;
              if (req.action === "unread") n.readAt = null;
              if (req.action === "archive") n.archivedAt ??= now;
              if (req.action === "unarchive") n.archivedAt = null;
            }
            await em.flush();
            // Row 2.20: reading an announcement's inbox item is a read receipt for the announcement.
            if (req.action === "read")
              await recordAnnouncementReads(
                em,
                a.tenantID,
                a.userID,
                rows.flatMap((n) =>
                  typeof n.data?.["announcementId"] === "string" ? [n.data["announcementId"]] : [],
                ),
                now,
              );
            return { updated: rows.length };
          }).then(async (out) => {
            // Their other devices and tabs refresh the badge and the list: an id, nothing more.
            if (out.updated > 0)
              await announce(
                recordChanged.publish(
                  memberChange(a.tenantID, a.userID, "notification", "mark", "update"),
                ),
              );
            return out;
          }),
      );
    }),
);

/**
 * `POST /notifications/:id/act` — record an inline action (Going / Can't go / Pay / Acknowledge).
 * Pay only navigates (never charges); acknowledge marks read.
 */
export const actOnNotification = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/notifications/:id/act" },
  async (req: Idem & { id: string; action: string }): Promise<NotificationWire> =>
    guard(async () => {
      const a = me();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "actOnNotification",
          key: req.idempotencyKey,
        },
        () =>
          read(a, async (em) => {
            // idem-sweep: checked. The read is the caller's own inbox (recipient = caller), which
            // never changes hands; the not-found is the notification's existence there.
            fromPublicId("notification", req.id);
            const n = await em.findOne(NotificationRow, {
              id: req.id as never,
              recipientUserId: a.userID as never,
            });
            if (!n)
              throw coded.notFound(
                "notifications_notification_not_found",
                "notification not found",
              );
            if (!n.actions.some((x) => x.kind === req.action))
              throw coded.invalidArgument(
                "notifications_that_action_is_not_offered_here",
                "That action isn't offered here",
              );
            n.actedWith = req.action;
            n.readAt ??= new Date();
            await em.flush();
            return noteWire(n, false, await academyZone(a.tenantID));
          }),
      );
    }),
);

// --- preferences + devices ---------------------------------------------------------------------------

export interface CategoryViewWire {
  category: string;
  label: string;
  description: string;
  mandatory: boolean;
  mandatoryReason: string | null;
  locked: string[];
}
type ModuleOn = (module: NotificationCategoryModule) => boolean;

/**
 * Which category modules are on for the caller, answered by the shared module gate (./gate.ts,
 * makeModuleGate; ACA-2890), never a private read: a stored OFF leaves the category out, so does a
 * global kill switch over the academy's ON, and while config can't be read the shared rules decide
 * (kill switch last known engaged or not known: off; else the academy's last-known answer; else
 * the row's `whenUnknown`, closed for the community, so its category is never offered by mistake).
 */
async function categoryModulesOn(a: Caller): Promise<ModuleOn> {
  const modules = [...new Set(Object.values(NOTIFICATION_CATEGORY_MODULES))];
  const on = new Set<NotificationCategoryModule>();
  await Promise.all(
    modules.map(async (m) => {
      if (await gate.moduleOn(m, a.tenantID)) on.add(m);
    }),
  );
  return (m) => on.has(m);
}

/**
 * The categories as listed to the caller. A category whose module is off for the academy (the
 * community) is left out (review 2026-11-12, F5): not in preferences, not in the defaults.
 */
const categoryViews = (moduleOn: ModuleOn): CategoryViewWire[] =>
  NOTIFICATION_CATEGORIES.filter((c) => notificationCategoryOffered(c, moduleOn)).map((c) => ({
    category: c,
    label: CATEGORY_INFO[c].label,
    description: CATEGORY_INFO[c].description,
    mandatory: CATEGORY_INFO[c].mandatory,
    mandatoryReason: (CATEGORY_INFO[c] as { mandatoryReason?: string }).mandatoryReason ?? null,
    locked: NOTIFICATION_CHANNELS.filter((ch) => isLockedCell(c, ch)),
  }));
/** Labels from CHANNEL_INFO; availability per academy (`channelAvailability`), never static. */
const channelViews = (avail: Partial<Record<string, boolean>>) =>
  NOTIFICATION_CHANNELS.map((c) => ({
    channel: c as string,
    label: CHANNEL_INFO[c].label,
    available: avail[c] ?? CHANNEL_INFO[c].available,
  }));

export interface PreferenceWire {
  userId: string;
  timezone: string;
  matrix: Record<string, Record<string, boolean>>;
  quietHours: { enabled: boolean; start: string; end: string };
  mode: Record<string, string>;
  digestAt: string;
  children: Record<string, { paused?: boolean; matrix?: Record<string, Record<string, boolean>> }>;
}

export interface PreferencesViewWire {
  preference: PreferenceWire;
  categories: CategoryViewWire[];
  channels: { channel: string; label: string; available: boolean }[];
  /** Guardians: the children per-child settings apply to. */
  children: { athleteId: string; name: string }[];
  pushDevices: number;
}

async function preferencesView(em: EntityManager, a: Caller, moduleOn: ModuleOn) {
  const preference = (await preferenceOf(em, a.userID)) as unknown as PreferenceWire;
  const devices = await em.count(PushDeviceRow, { userId: a.userID as never, revokedAt: null });
  return {
    preference,
    categories: categoryViews(moduleOn),
    channels: channelViews(await channelAvailability(em)),
    pushDevices: devices,
  };
}

/** `GET /notifications/preferences` */
export const notificationPreferences = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/notifications/preferences" },
  async (): Promise<PreferencesViewWire> =>
    guard(async () => {
      const a = me();
      const moduleOn = await categoryModulesOn(a);
      const view = await read(a, (em) => preferencesView(em, a, moduleOn));
      return { ...view, children: await childrenOf() };
    }),
);

interface PreferencePatchWire {
  timezone?: string;
  quietHours?: { enabled: boolean; start: string; end: string };
  digestAt?: string;
  mode?: Record<string, string>;
  matrix?: Record<string, Record<string, boolean>>;
  children?: Record<
    string,
    { paused?: boolean; matrix?: Record<string, Record<string, boolean>> } | null
  >;
}

function checkPatch(p: PreferencePatchWire) {
  for (const [c, m] of Object.entries(p.mode ?? {})) {
    if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(c))
      throw coded.invalidArgument("notifications_unknown_category", `unknown category ${c}`);
    if (m !== "instant" && m !== "digest")
      throw coded.invalidArgument(
        "notifications_delivery_is_instant_or_digest",
        "Delivery is instant or digest",
      );
  }
  for (const [c, row] of Object.entries(p.matrix ?? {})) {
    if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(c))
      throw coded.invalidArgument("notifications_unknown_category", `unknown category ${c}`);
    for (const [ch, on] of Object.entries(row)) {
      if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(ch))
        throw coded.invalidArgument("notifications_unknown_channel", `unknown channel ${ch}`);
      if (!on && isLockedCell(c as NotificationCategory, ch as NotificationChannel))
        throw coded.invalidArgument(
          "notifications_cannot_be_turned_off",
          `${CATEGORY_INFO[c as NotificationCategory].label} can't be turned off on ${ch}`,
        );
    }
  }
  for (const hhmm of [p.quietHours?.start, p.quietHours?.end, p.digestAt])
    if (hhmm !== undefined)
      try {
        parseClock(hhmm);
      } catch {
        throw coded.invalidArgument("notifications_times_are_hh_mm", "Times are HH:MM");
      }
  if (p.timezone)
    try {
      // Throws a RangeError for a zone the runtime does not know (constructing is the check).
      Intl.DateTimeFormat("en", { timeZone: p.timezone });
    } catch {
      throw coded.invalidArgument("notifications_unknown_timezone", "Unknown timezone");
    }
}

/** `PATCH /notifications/preferences` — locked mandatory cells refuse to turn off (invalid_argument). */
export const updateNotificationPreferences = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/notifications/preferences",
  },
  async (req: Idem & { patch: PreferencePatchWire }): Promise<PreferencesViewWire> =>
    guard(async () => {
      const a = me();
      checkPatch(req.patch);
      const moduleOn = await categoryModulesOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updatePreferences",
          key: req.idempotencyKey,
        },
        () =>
          read(a, async (em) => {
            await rememberTenant(em, a.tenantID);
            const cur = await preferenceOf(em, a.userID);
            const matrix = { ...cur.matrix };
            for (const [c, row] of Object.entries(req.patch.matrix ?? {}))
              matrix[c as NotificationCategory] = { ...matrix[c as NotificationCategory], ...row };
            const children = { ...cur.children };
            for (const [id, v] of Object.entries(req.patch.children ?? {})) {
              if (v === null) delete children[id];
              else children[id] = v as Preference["children"][string];
            }
            const next: Omit<Preference, "userId"> = {
              timezone: req.patch.timezone ?? cur.timezone,
              matrix,
              quietHours: req.patch.quietHours ?? cur.quietHours,
              mode: { ...cur.mode, ...(req.patch.mode as Preference["mode"]) },
              digestAt: req.patch.digestAt ?? cur.digestAt,
              children,
            };
            await em.execute(
              `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now())
             ON CONFLICT (tenant_id, user_id) DO UPDATE SET preference = EXCLUDED.preference, updated_at = now()`,
              [fromPublicId("user", a.userID), JSON.stringify(next)],
            );
            return preferencesView(em, a, moduleOn);
          }).then(async (view) => ({ ...view, children: await childrenOf() })),
      );
    }),
);

const EXPO_TOKEN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,}\]$/;

/** A device token the platform accepts: Expo for ios / android, a browser subscription for web. */
function validPushToken(platform: "ios" | "android" | "web", token: string): boolean {
  return platform === "web" ? parseWebPushToken(token) !== null : EXPO_TOKEN.test(token);
}

/**
 * `POST /notifications/push-devices` — register the caller's device: an Expo push token (mobile)
 * or a browser PushSubscription encoded by `webPushToken` (console PWA, row 11.17).
 */
export const registerPushDevice = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/notifications/push-devices",
    tags: ["safety-always"],
    sensitive: true,
  },
  async (
    req: Idem & { platform: "ios" | "android" | "web"; token: string },
  ): Promise<{ devices: number }> =>
    guard(async () => {
      const a = me();
      if (!validPushToken(req.platform, req.token))
        throw coded.invalidArgument(
          "notifications_not_push_token_for_this_platform",
          "Not a push token for this platform",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "registerPushDevice",
          key: req.idempotencyKey,
        },
        () =>
          read(a, async (em) => {
            await rememberTenant(em, a.tenantID);
            const existing = await em.findOne(PushDeviceRow, { token: req.token });
            if (existing) {
              existing.userId = a.userID as never;
              existing.platform = req.platform;
              existing.revokedAt = null;
            } else
              em.create(PushDeviceRow, {
                id: newPublicId("pushDevice"),
                tenantId: a.tenantID as never,
                userId: a.userID as never,
                platform: req.platform,
                token: req.token,
                createdAt: new Date(),
                revokedAt: null,
              });
            await em.flush();
            return {
              devices: await em.count(PushDeviceRow, {
                userId: a.userID as never,
                revokedAt: null,
              }),
            };
          }),
      );
    }),
);

/** Revokes one of the caller's own push devices; another user's token is a silent no-op. */
function revokeOwnPushDevice(token: string): Promise<{ devices: number }> {
  return guard(async () => {
    if (!EXPO_TOKEN.test(token) && !isWebPushToken(token))
      throw coded.invalidArgument("notifications_not_push_token", "Not a push token");
    const a = me();
    return read(a, async (em) => {
      const row = await em.findOne(PushDeviceRow, {
        token,
        userId: a.userID as never,
        revokedAt: null,
      });
      if (row) {
        row.revokedAt = new Date();
        await em.flush();
      }
      return {
        devices: await em.count(PushDeviceRow, { userId: a.userID as never, revokedAt: null }),
      };
    });
  });
}

/**
 * `POST /notifications/push-devices/revoke` — revoke the caller's push device (sign-out,
 * spec 050 14.2). The push token travels in the BODY, never the path (ACA-2952 G5: an API path
 * lands in request logs and traces, and push tokens are never logged). Owner-scoped: another
 * user's token is a silent no-op. Naturally idempotent. `sensitive`: the token is redacted from
 * the request's trace too (ACA-2952 v2).
 */
export const unregisterPushDevice = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/notifications/push-devices/revoke",
    sensitive: true,
    tags: ["safety-always"],
  },
  async (req: { token: string }): Promise<{ devices: number }> => revokeOwnPushDevice(req.token),
);

/** What the legacy revoke answers after its window: where the revoke went (never a count). */
export const PUSH_REVOKE_MOVED = movedHint("POST /notifications/push-devices/revoke");

/**
 * The legacy revoke's answer at `now` (exported for tests): inside the window the one write (the
 * caller's own device revoked; the answer is a count of the caller's own devices, no data of
 * anyone else); after it, only the hint.
 */
export async function legacyPushRevoke(
  token: string,
  now: Date,
  revoke: (token: string) => Promise<{ devices: number }> = revokeOwnPushDevice,
): Promise<{ devices: number }> {
  if (!legacyOpen("pushDeviceRevoke", now))
    throw coded.notFound("notifications_not_found", PUSH_REVOKE_MOVED);
  return revoke(token);
}

/**
 * `DELETE /notifications/push-devices/:token` — LEGACY (ACA-2952 G5, trace leak f2): the same
 * revoke for app builds released before the body form, which still call this path on sign-out (a
 * revoke that stopped working would keep pushing to a signed-out phone). New clients use
 * `POST /notifications/push-devices/revoke`. Window: through 2026-12-15 (lib/legacy-window.ts
 * `pushDeviceRevoke`, policy `tokenPaths.legacy`); after it the row answers only the hint, and the
 * route is deleted. The path it is called on is recorded by Encore: the row's trace sampling is 0%
 * for the window (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export const unregisterPushDeviceByPath = api(
  {
    expose: true,
    auth: true,
    method: "DELETE",
    path: "/notifications/push-devices/:token",
    sensitive: true,
    tags: ["safety-always"],
  },
  async (req: { token: string }): Promise<{ devices: number }> =>
    guard(() => legacyPushRevoke(req.token, new Date())),
);

/** A fallback order names each known hop at most once (13.8); an empty list turns fallback off. */
export function checkFallback(order: readonly string[] | undefined) {
  if (!order) return;
  if (new Set(order).size !== order.length)
    throw coded.invalidArgument(
      "notifications_each_fallback_channel_can_appear_once",
      "Each fallback channel can appear once",
    );
  for (const c of order)
    if (!(FALLBACK_CHANNELS as readonly string[]).includes(c))
      throw coded.invalidArgument(
        "notifications_unknown_fallback_channel",
        `unknown fallback channel ${c}`,
      );
}

// --- academy defaults (console) --------------------------------------------------------------------------

export interface NotificationTemplateWire {
  key: string;
  category: string;
  name: string;
  description: string;
  channels: string[];
  emailTemplate: string | null;
  mandatory: boolean;
  /** Deliveries of this kind in the last 30 days. */
  sent30d: number;
  /**
   * Spec 051 §52 (ACA-379): whether the academy sends its own wording for this template, in any
   * language or channel: "published" (live), "draft" (saved, not live yet) or "standard".
   */
  copy: TemplateCopyState;
}

export type TemplateCopyState = "standard" | "draft" | "published";

export interface AdminSettingsWire {
  templates: NotificationTemplateWire[];
  defaults: Record<string, Record<string, boolean>>;
  modes: Record<string, string>;
  quietHours: { enabled: boolean; start: string; end: string };
  digestAt: string;
  timezone: string;
  categories: CategoryViewWire[];
  channels: { channel: string; label: string; available: boolean }[];
  /** Backlog 13.8: the hops after a failed WhatsApp send, in order (empty = no fallback). */
  fallback: FallbackChannel[];
  /** The WhatsApp template notifications send and Meta's approval status per language. */
  whatsappTemplate: { name: string; languages: TemplateReadiness[] };
  canEdit: boolean;
}

/** The academy's own copy per catalogue key: published wins over a draft (ACA-379). */
async function copyByTemplate(
  em: EntityManager,
  tenantUuid: string,
): Promise<Map<string, TemplateCopyState>> {
  const rows = await em.execute<{ key: string; published: boolean; draft: boolean }[]>(
    `SELECT key, bool_or(status = 'published') AS published, bool_or(status = 'draft') AS draft
       FROM notification_template_overrides
      WHERE tenant_id = ?::uuid
      GROUP BY key`,
    [tenantUuid],
  );
  return new Map(
    rows.map((r) => [r.key, r.published ? "published" : r.draft ? "draft" : "standard"]),
  );
}

/** Deliveries per `category.kind` in the last 30 days (the template list's "sent" column). */
async function sentByTemplate(em: EntityManager, tenantUuid: string): Promise<Map<string, number>> {
  const rows = await em.execute<{ key: string; n: string }[]>(
    `SELECT n.category || '.' || n.kind AS key, COUNT(*)::text AS n
       FROM deliveries d JOIN notifications n ON n.id = d.notification_id
      WHERE n.tenant_id = ?::uuid AND d.created_at > now() - interval '30 days'
      GROUP BY 1`,
    [tenantUuid],
  );
  return new Map(rows.map((r) => [r.key, Number(r.n)]));
}

const adminView = (
  d: AcademyDefaults,
  canEdit: boolean,
  sent: Map<string, number>,
  copies: Map<string, TemplateCopyState>,
  avail: Partial<Record<string, boolean>>,
  whatsappTemplate: AdminSettingsWire["whatsappTemplate"],
  moduleOn: ModuleOn,
): AdminSettingsWire => ({
  templates: NOTIFICATION_TEMPLATES.map((t) => ({
    ...t,
    channels: [...t.channels],
    mandatory:
      t.key === "payments.payment_failed" ||
      CATEGORY_INFO[t.category as NotificationCategory].mandatory,
    sent30d: sent.get(t.key) ?? 0,
    copy: copies.get(t.key) ?? "standard",
  })),
  defaults: d.matrix as never,
  modes: d.mode as never,
  quietHours: d.quietHours,
  digestAt: d.digestAt,
  timezone: d.timezone,
  categories: categoryViews(moduleOn),
  channels: channelViews(avail),
  fallback: d.fallback,
  whatsappTemplate,
  canEdit,
});

/** `GET /notifications/admin/settings` */
export const adminNotificationSettings = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/notifications/admin/settings",
  },
  async (): Promise<AdminSettingsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "console.access", null);
      const moduleOn = await categoryModulesOn(a);
      return read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        return adminView(
          await loadDefaults(em),
          can(a, "notifications.settings.edit", null),
          await sentByTemplate(em, tenantUuid),
          await copyByTemplate(em, tenantUuid),
          await channelAvailability(em),
          await templateStatus(em),
          moduleOn,
        );
      });
    }),
);

/** `PATCH /notifications/admin/settings` — the academy's defaults (notifications.settings.edit). */
export const updateNotificationDefaults = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/notifications/admin/settings",
  },
  async (
    req: Idem & PreferencePatchWire & { fallback?: FallbackChannel[] },
  ): Promise<AdminSettingsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "notifications.settings.edit", null);
      checkPatch(req);
      checkFallback(req.fallback);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateDefaults",
          key: req.idempotencyKey,
        },
        async () => {
          const next = await read(a, async (em) => {
            const tenantUuid = fromPublicId("tenant", a.tenantID);
            await rememberTenant(em, a.tenantID);
            const cur = await loadDefaults(em);
            const matrix = { ...cur.matrix };
            for (const [c, row] of Object.entries(req.matrix ?? {}))
              matrix[c as NotificationCategory] = { ...matrix[c as NotificationCategory], ...row };
            const d = defaultsFrom({
              matrix,
              mode: { ...cur.mode, ...(req.mode as AcademyDefaults["mode"]) },
              quietHours: req.quietHours ?? cur.quietHours,
              digestAt: req.digestAt ?? cur.digestAt,
              timezone: req.timezone ?? cur.timezone,
              fallback: req.fallback ?? cur.fallback,
            });
            await em.execute(
              `INSERT INTO academy_defaults (tenant_id, settings, updated_at) VALUES (?, ?::jsonb, now())
             ON CONFLICT (tenant_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = now()`,
              [tenantUuid, JSON.stringify(d)],
            );
            return {
              d,
              sent: await sentByTemplate(em, tenantUuid),
              copies: await copyByTemplate(em, tenantUuid),
              avail: await channelAvailability(em),
              wa: await templateStatus(em),
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: rootOf(a),
            target: { type: "settings", id: "notifications", label: "Notification defaults" },
            changes: [
              {
                field: "defaults",
                after: Object.keys(req).filter((k) => k !== "idempotencyKey"),
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return adminView(
            next.d,
            true,
            next.sent,
            next.copies,
            next.avail,
            next.wa,
            await categoryModulesOn(a),
          );
        },
      );
    }),
);

// --- announcements ----------------------------------------------------------------------------------------

const COACH_ROLES = new Set(["coach", "head_coach", "assistant_coach"]);
function personaOf(role: string | null): AnnouncementPersona | null {
  if (!role) return null;
  if (role === "guardian") return "guardian";
  if (role === "athlete") return "athlete";
  if (COACH_ROLES.has(role)) return "coach";
  return "staff";
}

/** Scopes (tenancy) and active teams (the schedule board) an announcement can target. */
async function audienceDirectory(): Promise<{
  scopes: { id: string; name: string; kind: string; path: string }[];
  teams: {
    id: string;
    name: string;
    branchScopeId: string;
    branchName: string;
    sportKey: string;
  }[];
}> {
  const ctx = await tenancy.context();
  const scopes = ctx.scopes
    .filter((x) => x.status !== "archived" && x.type !== "team")
    .map((x) => ({ id: x.id, name: x.name, kind: x.type, path: x.path }));
  const scopeName = new Map(scopes.map((x) => [x.id, x.name]));
  let teams: Awaited<ReturnType<typeof audienceDirectory>>["teams"] = [];
  try {
    const now = Date.now();
    const board = await scheduling.scheduleBoard({
      from: new Date(now).toISOString(),
      to: new Date(now + 86_400_000).toISOString(),
    });
    const branchName = new Map(board.branches.map((b) => [b.scopeId, b.name]));
    teams = board.teams.map((t) => ({
      id: t.id,
      name: t.name,
      branchScopeId: t.branchScopeId,
      branchName: branchName.get(t.branchScopeId) ?? scopeName.get(t.branchScopeId) ?? "",
      sportKey: t.sportKey,
    }));
  } catch {
    teams = [];
  }
  return { scopes, teams };
}

/** Scope + team names for `describeAudience` ("Guardians in U12 Lions"). */
async function audienceNames(): Promise<Record<string, string>> {
  try {
    const d = await audienceDirectory();
    return Object.fromEntries([
      ...d.scopes.map((x) => [x.id, x.name]),
      ...d.teams.map((x) => [x.id, x.name]),
    ]);
  } catch {
    return {};
  }
}

export interface AudienceOptionsWire {
  scopes: { id: string; name: string; kind: string; path: string }[];
  teams: {
    id: string;
    name: string;
    branchScopeId: string;
    branchName: string;
    sportKey: string;
  }[];
  personas: { persona: string; label: string; description: string }[];
}

/** `GET /notifications/admin/audience/options` — what the composer can target (announcements.send). */
export const adminAudienceOptions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/notifications/admin/audience/options",
  },
  async (): Promise<AudienceOptionsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "announcements.send", null);
      const d = await audienceDirectory();
      return {
        ...d,
        personas: (Object.keys(ANNOUNCEMENT_PERSONA_LABELS) as AnnouncementPersona[]).map((p) => ({
          persona: p,
          ...ANNOUNCEMENT_PERSONA_LABELS[p],
        })),
      };
    }),
);

interface AudienceWire {
  scopeIds: string[];
  teamIds: string[];
  personas: string[];
}

/**
 * Whether an announcement goes to families at once (ACA-3565 "Message all families at once"): a
 * family persona (guardians or athletes) and no team list, so its reach is the academy or a scope.
 */
function reachesAllFamilies(audience: AudienceWire): boolean {
  return (
    audience.teamIds.length === 0 &&
    audience.personas.some((p) => p === "guardian" || p === "athlete")
  );
}

/**
 * Recipients: grants (iam) of the chosen personas at / under the chosen scopes (guardian and
 * athlete grants sit on the academy root, so they count for "whole academy"); team audiences go
 * through the roster (people) and the guardian links this service keeps.
 */
async function resolveAudience(
  a: Caller,
  audience: AudienceWire,
): Promise<{ userIds: string[]; byPersona: Record<string, number> }> {
  const personas = new Set(
    (audience.personas.length
      ? audience.personas
      : ["guardian", "athlete", "coach", "staff"]) as AnnouncementPersona[],
  );
  const paths = await Promise.all(
    audience.scopeIds.map(async (id) => (await tenancy.resolveScope({ scopeId: id })).path),
  );
  const users = new Map<string, AnnouncementPersona>();
  if (audience.teamIds.length === 0) {
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const r = await iam.listGrants({ cursor, limit: 100 });
      for (const g of r.items) {
        const p = personaOf(g.role);
        if (!p || !personas.has(p)) continue;
        const under =
          paths.length === 0 ||
          paths.some((x) => g.scopePath === x || g.scopePath.startsWith(`${x}.`));
        const familyAtRoot = (p === "guardian" || p === "athlete") && paths.length === 0;
        if (under || familyAtRoot) users.set(g.subjectUserId, p);
      }
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
  } else if (personas.has("guardian")) {
    const athleteIds: string[] = [];
    for (const teamId of audience.teamIds)
      athleteIds.push(...(await people.teamRoster({ teamId })).roster.map((x) => x.athleteId));
    if (athleteIds.length)
      await read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const rows = await em.execute<{ user_id: string }[]>(
          `SELECT DISTINCT user_id::text AS user_id FROM guardian_links WHERE tenant_id = ?::uuid AND athlete_id = ANY(?::uuid[])`,
          [tenantUuid, `{${athleteIds.map((x) => fromPublicId("athlete", x)).join(",")}}`],
        );
        for (const r of rows) users.set(toPublicId("user", r.user_id), "guardian");
      });
  }
  const byPersona: Record<string, number> = { guardian: 0, athlete: 0, coach: 0, staff: 0 };
  for (const p of users.values()) byPersona[p] = (byPersona[p] ?? 0) + 1;
  return { userIds: [...users.keys()], byPersona };
}

/** `POST /notifications/admin/audience/preview` — recipient count by persona. */
export const previewAudience = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/notifications/admin/audience/preview",
  },
  async (
    req: AudienceWire,
  ): Promise<{
    recipients: number;
    byPersona: Record<string, number>;
    description: string;
    sample: string[];
  }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "announcements.send", null);
      const r = await resolveAudience(a, req);
      const names = await namesOf(r.userIds.slice(0, 5));
      return {
        recipients: r.userIds.length,
        byPersona: r.byPersona,
        description: describeAudience(req as never, await audienceNames()),
        // Up to 5 recipient names for the review step (names only; never stored).
        sample: r.userIds
          .slice(0, 5)
          .map((u) => names.get(u))
          .filter((n): n is string => !!n),
      };
    }),
);

interface AnnouncementInputWire extends Idem {
  audience: AudienceWire;
  channels: string[];
  title: string;
  body: string;
  translations?: Record<string, { title: string; body: string }>;
  pinned?: boolean;
  sendAt: string | null;
}

/** `POST /notifications/admin/announcements` — send now or schedule (announcements.send). */
export const sendAnnouncement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/notifications/admin/announcements",
  },
  async (
    req: AnnouncementInputWire,
  ): Promise<{
    announcementId: string;
    /** `sending` (the fan-out runs in the background), `scheduled`, or `sent` (nobody to send to). */
    status: string;
    recipients: number;
    /** Always 0 now: the fan-out runs in the background; progress is on the announcements feed. */
    deliveries: number;
    sendAt: string;
  }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "announcements.send", null);
      if (req.title.trim().length < 3)
        throw coded.invalidArgument("notifications_add_title", "Add a title");
      if (req.body.trim().length < 3)
        throw coded.invalidArgument("notifications_write_message", "Write the message");
      // Validate translations: each locale must have both title and body, or neither
      const translations: Record<string, { title: string; body: string }> = {};
      for (const [locale, t] of Object.entries(req.translations ?? {})) {
        if (locale !== "ar" && locale !== "ru")
          throw coded.invalidArgument(
            "notifications_unsupported_locale",
            `unsupported locale ${locale}`,
          );
        const hasTitle = t.title && t.title.trim().length >= 3;
        const hasBody = t.body && t.body.trim().length >= 3;
        if ((hasTitle && !hasBody) || (!hasTitle && hasBody))
          throw coded.invalidArgument(
            "notifications_translation_for_must_have_both_title",
            `translation for ${locale} must have both title and body`,
          );
        if (hasTitle && hasBody) {
          if (t.title.trim().length > 200)
            throw coded.invalidArgument(
              "notifications_translation_title_for_is_too_long",
              `translation title for ${locale} is too long`,
            );
          if (t.body.trim().length > 1000)
            throw coded.invalidArgument(
              "notifications_translation_body_for_is_too_long",
              `translation body for ${locale} is too long`,
            );
          translations[locale] = { title: t.title.trim(), body: t.body.trim() };
        }
      }
      const channels = [...new Set(req.channels)];
      for (const c of channels)
        if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(c))
          throw coded.invalidArgument("notifications_unknown_channel", `unknown channel ${c}`);
      if (!channels.length)
        throw coded.invalidArgument(
          "notifications_pick_at_least_one_channel",
          "Pick at least one channel",
        );
      for (const p of req.audience.personas)
        if (!Object.hasOwn(ANNOUNCEMENT_PERSONA_LABELS, p))
          throw coded.invalidArgument("notifications_unknown_persona", `unknown persona ${p}`);
      // ACA-3565: a message to families beyond named teams (the academy or a branch, guardians or
      // athletes) asks "Confirm it's you" when the academy chose so; messages to teams aren't asked.
      if (reachesAllFamilies(req.audience))
        await requireStepUpFor(a, "messageAllFamilies", stepUpReaders(a.tenantID));
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendAnnouncement",
          key: req.idempotencyKey,
        },
        async () => {
          const { userIds } = await resolveAudience(a, req.audience);
          const audienceLabel = describeAudience(req.audience as never, await audienceNames());
          const now = new Date();
          const sendAt = req.sendAt ? new Date(parseIsoDateTime(req.sendAt, "sendAt")) : now;
          const scheduled = sendAt.getTime() > now.getTime() + 60_000;
          // ACA-2120: record it once per Idempotency-Key (unique index, in this request's own
          // transaction), hand the fan-out to the background only if this request created the
          // row, and answer at once.
          const rec = await read(a, async (em) => {
            await rememberTenant(em, a.tenantID);
            return recordAnnouncement(em, a.tenantID, {
              audience: req.audience,
              channels,
              title: req.title.trim(),
              body: req.body.trim(),
              translations,
              pinned: req.pinned ?? false,
              sendAt,
              userIds,
              audienceLabel,
              createdBy: a.userID,
              idempotencyKey: req.idempotencyKey,
              now,
            });
          });
          let status = rec.status;
          if (rec.created) {
            if (!scheduled && userIds.length > 0)
              // null: the cron claimed it first, so it is fanning out already.
              status = (await startFanOut(a.tenantID, rec.id, userIds.length)) ?? "sending";
            await recordAudit(a, a.tenantID, {
              action: "announcement.sent",
              scopePath: rootOf(a),
              // The id only: the title is the sender's free text and stays out of the audit log.
              target: { type: "announcement", id: rec.id, label: rec.id },
              changes: [
                { field: "recipients", after: userIds.length, class: "public" },
                { field: "channels", after: channels, class: "public" },
                { field: "sendAt", after: sendAt.toISOString(), class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          }
          return {
            announcementId: rec.id,
            status,
            recipients: rec.recipients,
            deliveries: 0,
            sendAt: rec.sendAt.toISOString(),
          };
        },
      );
    }),
);

export interface AnnouncementWire {
  id: string;
  title: string;
  body: string;
  publishedAt: string;
  audience: string;
  author: string;
  pinned: boolean;
  /** `sending` while the background fan-out runs, then `sent` (or `sent_with_failures`). */
  status: "sending" | "sent" | "sent_with_failures";
  /** Delivery progress (ACA-2120): staff who may send only; null for everyone else. */
  progress: AnnouncementProgress | null;
}

/**
 * `GET /notifications/announcements` — the announcements feed: sent announcements the caller
 * received (staff who may send see every sent one), pinned first, newest first, at most 50.
 * Scheduled ones appear once the deliveries cron releases them; `sending` ones while they fan out.
 */
export const announcements = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/notifications/announcements",
  },
  async (): Promise<{ items: AnnouncementWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("announcements", a.tenantID);
      const all = can(a, "announcements.send", null);
      const rows = await read(a, (em) =>
        em.find(
          AnnouncementRow,
          all
            ? {
                status: { $in: ["sending", "sent", "sent_with_failures"] },
                sendAt: { $lte: new Date() },
              }
            : {
                status: { $in: ["sending", "sent", "sent_with_failures"] },
                sendAt: { $lte: new Date() },
                recipientIds: { $contains: [fromPublicId("user", a.userID)] } as never,
              },
          { orderBy: { pinned: "desc", sendAt: "desc" }, limit: 50 },
        ),
      );
      const progress = all
        ? await read(a, (em) =>
            announcementProgress(
              em,
              a.tenantID,
              rows.map((r) => ({ id: r.id, recipients: r.recipients, channels: r.channels })),
            ),
          )
        : null;
      const authors = await namesOf(rows.map((r) => r.createdBy as string));
      // The caller reads each announcement in their own language when it was translated.
      const locale = rows.length
        ? await recipientLocale(a.tenantID, a.userID, await academyOf(a.tenantID))
        : "en";
      return {
        items: rows.map((r) => {
          const tr = r.translations?.[locale];
          return {
            id: r.id,
            title: tr?.title ?? r.title,
            body: tr?.body ?? r.body,
            publishedAt: r.sendAt.toISOString(),
            audience: r.audienceLabel ?? describeAudience(r.audience as never),
            author: authors.get(r.createdBy as string) ?? "Academy",
            pinned: r.pinned,
            status: r.status === "sending" || r.status === "sent_with_failures" ? r.status : "sent",
            progress: progress?.get(r.id) ?? null,
          };
        }),
      };
    }),
);

// --- delivery log ------------------------------------------------------------------------------------------

export interface DeliveryLogRowWire {
  id: string;
  notificationId: string;
  recipientUserId: string;
  channel: string;
  mode: string;
  status: string;
  attempts: { at: string; status: string; error?: string }[];
  providerRef: string | null;
  nextRetryAt: string | null;
  lastError: string | null;
  createdAt: string;
  title: string;
  category: string;
  kind: string;
  canRetry: boolean;
  recipientName: string;
}

const logRow = (
  d: DeliveryE,
  n: NotificationE | undefined,
  recipientName = "",
): DeliveryLogRowWire => ({
  id: d.id,
  notificationId: d.notificationId,
  recipientUserId: d.recipientUserId,
  channel: d.channel,
  mode: d.mode,
  status: d.status,
  attempts: d.attempts.map((x) => ({ ...x })),
  providerRef: d.providerRef ?? null,
  nextRetryAt: d.nextRetryAt?.toISOString() ?? null,
  lastError: d.lastError ?? null,
  createdAt: d.createdAt.toISOString(),
  title: n?.title ?? "",
  category: n?.category ?? "",
  kind: n?.kind ?? "",
  // Only a failed delivery with the real content: a lost-recipient placeholder has none.
  canRetry: d.status === "failed" && !(n && isLostPlaceholder(n)),
  recipientName,
});

/** `GET /notifications/admin/deliveries` — the delivery log with totals by status. */
export const adminDeliveryLog = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/notifications/admin/deliveries",
  },
  async (req: {
    status?: Query<"status">;
    channel?: Query<"channel">;
    category?: Query<"category">;
    /**
     * One announcement's sends only (ACA-2134): the announcements list's "N couldn't be sent"
     * link opens the log filtered to it. The totals then count that announcement's sends.
     */
    announcementId?: Query<"announcementId">;
    /** Recipient name or title contains (case-insensitive). */
    q?: Query<"q">;
    cursor?: Query<"cursor">;
    limit?: Query<number, "limit">;
  }): Promise<{
    items: DeliveryLogRowWire[];
    nextCursor: string | null;
    totals: Record<string, number>;
  }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "notifications.deliveries.retry", null);
      const limit = Math.max(1, Math.min(100, req.limit ?? 50));
      const q = req.q?.trim().toLowerCase() || null;
      const announcementId = req.announcementId?.trim() || null;
      if (announcementId) fromPublicId("announcement", announcementId);
      const out = await read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const where: Record<string, unknown> = {};
        if (req.status) where.status = req.status;
        if (req.channel) where.channel = req.channel;
        if (req.cursor) where.createdAt = { $lt: new Date(parseIsoDateTime(req.cursor, "cursor")) };
        // An announcement's sends hang off its inbox rows (one per recipient, a lost recipient's
        // placeholder included), each tagged with the announcement's id.
        const announcementNotes = announcementId
          ? (
              await em.execute<{ id: string }[]>(
                `SELECT id::text AS id FROM notifications
                  WHERE tenant_id = ?::uuid AND category = 'announcements'
                    AND data->>'announcementId' = ?`,
                [tenantUuid, announcementId],
              )
            ).map((x) => toPublicId("notification", x.id))
          : null;
        if (announcementNotes) where.notificationId = { $in: announcementNotes };
        // A text search scans a bounded window (the latest 500) and filters it here.
        let rows =
          announcementNotes && !announcementNotes.length
            ? []
            : await em.find(DeliveryRow, where, {
                orderBy: { createdAt: "desc" },
                limit: q || req.category ? 500 : limit + 1,
              });
        const notes = new Map(
          (rows.length
            ? await em.find(NotificationRow, {
                id: { $in: rows.map((r) => r.notificationId) as never[] },
              })
            : []
          ).map((n) => [n.id as string, n]),
        );
        if (req.category)
          rows = rows.filter((r) => notes.get(r.notificationId)?.category === req.category);
        // Academy-wide counts, or the one announcement's when the log is filtered to it.
        const t = await em.execute<{ status: string; n: string }[]>(
          announcementId
            ? `SELECT d.status, COUNT(*)::text AS n FROM deliveries d
                WHERE d.tenant_id = ?::uuid
                  AND d.notification_id IN (
                    SELECT n.id FROM notifications n
                     WHERE n.tenant_id = ?::uuid AND n.category = 'announcements'
                       AND n.data->>'announcementId' = ?)
                GROUP BY d.status`
            : `SELECT status, COUNT(*)::text AS n FROM deliveries WHERE tenant_id = ?::uuid GROUP BY status`,
          announcementId ? [tenantUuid, tenantUuid, announcementId] : [tenantUuid],
        );
        const totals: Record<string, number> = {
          queued: 0,
          sending: 0,
          sent: 0,
          delivered: 0,
          failed: 0,
          bounced: 0,
          skipped: 0,
        };
        for (const x of t) totals[x.status] = Number(x.n);
        return { rows, notes, totals };
      });
      const names = await namesOf(out.rows.map((r) => r.recipientUserId as string));
      let rows = out.rows;
      if (q)
        rows = rows.filter(
          (r) =>
            (names.get(r.recipientUserId as string) ?? "").toLowerCase().includes(q) ||
            (out.notes.get(r.notificationId)?.title ?? "").toLowerCase().includes(q),
        );
      const page = rows.slice(0, limit);
      return {
        items: page.map((d) =>
          logRow(d, out.notes.get(d.notificationId), names.get(d.recipientUserId as string) ?? ""),
        ),
        nextCursor: rows.length > limit ? page.at(-1)!.createdAt.toISOString() : null,
        totals: out.totals,
      };
    }),
);

/** `POST /notifications/admin/deliveries/:id/retry` — retry a failed delivery now. */
export const retryDelivery = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/notifications/admin/deliveries/:id/retry",
  },
  async (req: Idem & { id: string }): Promise<DeliveryLogRowWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "notifications.deliveries.retry", null);
      fromPublicId("delivery", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "retryDelivery",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the delivery's own existence.
          const d0 = await read(a, (em) => em.findOne(DeliveryRow, { id: req.id as never }));
          if (!d0) throw coded.notFound("notifications_delivery_not_found", "delivery not found");
          if (d0.status !== "failed")
            throw coded.failedPrecondition(
              "notifications_only_failed_delivery_can_be_retried",
              "Only a failed delivery can be retried",
            );
          // A recipient the announcement never reached has a placeholder, not the announcement:
          // retrying it would send an empty body (push / email / SMS) or report a false "sent".
          const note = await read(a, (em) =>
            em.findOne(NotificationRow, { id: d0.notificationId as never }),
          );
          if (note && isLostPlaceholder(note))
            throw coded.failedPrecondition(
              "notifications_lost_recipient_cannot_be_retried",
              "This recipient was never reached. Send the announcement to them again.",
            );
          await dispatchDue(a.tenantID, { deliveryId: d0.id });
          const name = (await namesOf([d0.recipientUserId as string])).get(
            d0.recipientUserId as string,
          );
          return read(a, async (em) => {
            const d = (await em.findOne(DeliveryRow, { id: req.id as never }))!;
            return logRow(
              d,
              (await em.findOne(NotificationRow, { id: d.notificationId as never })) ?? undefined,
              name ?? "",
            );
          });
        },
      );
    }),
);

// --- internal ------------------------------------------------------------------------------------------------

export interface IntentWire {
  category: string;
  kind: string;
  dedupeKey: string;
  recipientUserId: string;
  athleteId?: string | null;
  title: string;
  body: string;
  createdAt?: string;
  channels?: string[];
  data: Record<string, string | number | boolean | null>;
}

/**
 * Internal: deliver intents emitted by another service's own flow (safety, identity). The tenant
 * is the caller's (AuthData), never a field of the intent. Every intent of the request is
 * delivered (safety chunks its fan-outs into 500s; a longer request is processed in full, never
 * cut short with a 200 that hides the rest). The request is delivered per chunk, not per
 * recipient: what is the same for every intent is read once, what belongs to a recipient is read
 * once for the set, and the rows go in with multi-row inserts (`fanout.ts`); each recipient gets
 * exactly the rows a lone `deliverIntent` writes.
 *
 * `pushesOnlyInline` (safety's emergency hand-off, ACA-2249): only the emergency pushes are sent
 * inside the call; every other row (the emails, the texts) is recorded the same way and left to the
 * dispatch lanes, so the hand-off's next chunk never waits on the email provider's rate.
 */
export const emitIntents = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/intents",
    tags: ["writes-as-caller"],
  },
  async (req: {
    intents: IntentWire[];
    pushesOnlyInline?: boolean;
  }): Promise<{ delivered: number; duplicates: number }> =>
    guard(async () => {
      const a = me();
      // Every intent, however many: a request used to be cut at 500 with a 200 answer, so the
      // rest went nowhere and a retry couldn't tell. Every category is checked before anything is
      // written: a bad intent fails the whole call and the caller's retry (same dedupe keys)
      // re-sends it all, rather than half of it.
      for (const i of req.intents)
        if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(i.category))
          throw coded.invalidArgument(
            "notifications_unknown_category",
            `unknown category ${i.category}`,
          );
      const now = new Date();
      const results = await deliverIntents(
        a.tenantID,
        req.intents.map(
          (i) =>
            ({
              ...i,
              createdAt: i.createdAt ?? now.toISOString(),
            }) as unknown as NotificationIntent,
        ),
        now,
        { pushesOnlyInline: req.pushesOnlyInline === true },
      );
      let duplicates = 0;
      for (const r of results) if (r.duplicate) duplicates++;
      return { delivered: results.length - duplicates, duplicates };
    }),
);

/**
 * Internal: how many of these intents (by dedupe key, in the caller's academy) were delivered to
 * someone's inbox. Safety asks after a failed emergency hand-off: if any alert went out, the alert
 * is live and must not be shown as "Not sent" or discarded. Keys only, no content; at most 500.
 */
export const deliveredIntents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/notifications/intents/delivered" },
  async (req: { dedupeKeys: string[] }): Promise<{ delivered: number }> =>
    guard(async () => {
      const a = me();
      const keys = [...new Set(req.dedupeKeys)].slice(0, 500);
      if (!keys.length) return { delivered: 0 };
      return read(a, async (em) => ({
        delivered: await em.count(NotificationRow, { dedupeKey: { $in: keys } }),
      }));
    }),
);

// --- crons ------------------------------------------------------------------------------------------------------

/** Internal: due deliveries (instant / quiet-hours deferred / retries) and scheduled announcements. */
export const runDeliveries = api(
  { expose: false, method: "POST", path: "/internal/notifications/deliveries/run" },
  async (): Promise<{ attempted: number; announcements: number }> => {
    let released = 0;
    const attempted = await forEachTenant("deliveries", async (t) => {
      // Release, sweep, reap and dispatch are isolated: one failing never stops the others.
      const r = await runDeliveryCycle(t);
      released += r.announcements;
      return r.attempted;
    });
    // Heartbeat for GET /health/deep: best effort, never fails the run.
    await heartbeats.set({ name: "deliveries" }, Date.now()).catch(() => undefined);
    return { attempted, announcements: released };
  },
);

/** Internal: send every digest whose time has come. */
export const runDigests = api(
  { expose: false, method: "POST", path: "/internal/notifications/digests/run" },
  async (): Promise<{ digests: number }> => ({
    digests: await forEachTenant("digests", (t) => sendDigests(t)),
  }),
);

export type { InboxFolder };
