import { fromPublicId } from "@academorix/db";
import {
  inFolder,
  NOTIFICATION_CATEGORIES,
  parseIsoDateTime,
  type InboxFolder,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { config, settings } from "~encore/clients";

import { coded } from "../../lib/errors";
import type { ActionContext, Caller } from "../../lib/kit/action";
import { readOnlyError, suspendedError } from "../../lib/read-only";
import { announce, memberChange } from "../../lib/realtime/changes";
import { recordChanged } from "../live/events";
import { recordAnnouncementReads } from "./engagement";
import { NotificationRow, type NotificationE } from "./entities";
import type { NotificationCountsWire, NotificationWire } from "./wire";

/*
 * The inbox endpoints (GET /notifications, GET /notifications/counts, POST /notifications/mark,
 * POST /notifications/:id/act). The generated api.ts calls the handlers below; each body is the
 * body the hand-written endpoint had, run inside the tenant transaction the wrapper opens.
 */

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

const noteWire = (n: NotificationE, hints = false): NotificationWire => ({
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
  data: n.data,
  ai: hints && n.ai ? n.ai : null,
});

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

async function counts(
  em: EntityManager,
  userId: string,
  tenantUuid: string,
  suspended = false,
): Promise<NotificationCountsWire> {
  const rows = await em.execute<
    { category: string; unread: string; read: string; archived: string }[]
  >(
    `SELECT category,
            COUNT(*) FILTER (WHERE archived_at IS NULL AND read_at IS NULL)::text AS unread,
            COUNT(*) FILTER (WHERE archived_at IS NULL AND read_at IS NOT NULL)::text AS read,
            COUNT(*) FILTER (WHERE archived_at IS NOT NULL)::text AS archived
       FROM notifications WHERE tenant_id = ?::uuid AND recipient_user_id = ? AND in_inbox
        ${suspended ? `AND ${SUSPENDED_SQL}` : ""} GROUP BY category`,
    suspended
      ? [tenantUuid, fromPublicId("user", userId), `{${SUSPENDED_STAFF_KINDS.join(",")}}`]
      : [tenantUuid, fromPublicId("user", userId)],
  );
  const by = Object.fromEntries(NOTIFICATION_CATEGORIES.map((c) => [c, 0])) as Record<
    string,
    number
  >;
  let unread = 0;
  let readN = 0;
  let archived = 0;
  for (const r of rows) {
    by[r.category] = Number(r.unread);
    unread += Number(r.unread);
    readN += Number(r.read);
    archived += Number(r.archived);
  }
  return { unread, read: readN, archived, unreadByCategory: by };
}

/** Body of `notifications` — `GET /notifications`: the caller's inbox (All / Unread / Read / Archived), newest first. */
export async function notificationsHandler(
  { a, em }: ActionContext,
  req: { folder?: string; category?: string; athleteId?: string; cursor?: string; limit?: number },
): Promise<{
  items: NotificationWire[];
  nextCursor: string | null;
  counts: NotificationCountsWire;
}> {
  const folder = (req.folder ?? "all") as InboxFolder;
  const limit = Math.max(1, Math.min(100, req.limit ?? 50));
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const where: Record<string, unknown> = { recipientUserId: a.userID, inInbox: true };
  if (req.category) where.category = req.category;
  // Suspended: the child-safety notices only (see SUSPENDED_SQL).
  if (isSuspended(a)) Object.assign(where, suspendedFilter());
  if (req.athleteId) where.athleteId = req.athleteId;
  if (req.cursor) where.createdAt = { $lt: new Date(parseIsoDateTime(req.cursor, "cursor")) };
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
  return {
    items: page.map((n) => noteWire(n, hints)),
    nextCursor: rows.length > limit ? page.at(-1)!.createdAt.toISOString() : null,
    counts: await counts(em, a.userID, tenantUuid, isSuspended(a)),
  };
}

/** Body of `notificationCounts` — `GET /notifications/counts`: for the bell. */
export function notificationCountsHandler({
  a,
  em,
}: ActionContext): Promise<NotificationCountsWire> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  return counts(em, a.userID, tenantUuid, isSuspended(a));
}

/**
 * Body of `markNotifications` — `POST /notifications/mark`: read / unread / archive / unarchive
 * (ids or "all"). Own rows only. Tagged `safety-always` so an emergency or safeguarding notice can
 * be marked while the academy is read-only or suspended; then only the child-safety notices the
 * suspended inbox shows are marked: "all" marks those, and a named id outside them gets the
 * guard's own refusal.
 */
export async function markNotificationsHandler(
  { a, em }: ActionContext,
  req: { ids: string[] | "all"; action: "read" | "unread" | "archive" | "unarchive" },
): Promise<{ updated: number }> {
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
}

/** After the commit of `markNotifications`: their other devices and tabs refresh the badge and the list (an id, nothing more). */
export async function finishMarkNotifications(
  out: { updated: number },
  a: Caller,
): Promise<{ updated: number }> {
  if (out.updated > 0)
    await announce(
      recordChanged.publish(memberChange(a.tenantID, a.userID, "notification", "mark", "update")),
    );
  return out;
}

/**
 * Body of `actOnNotification` — `POST /notifications/:id/act`: record an inline action
 * (Going / Can't go / Pay / Acknowledge). Pay only navigates (never charges); acknowledge marks read.
 */
export async function actOnNotificationHandler(
  { a, em }: ActionContext,
  req: { id: string; action: string },
): Promise<NotificationWire> {
  fromPublicId("notification", req.id);
  const n = await em.findOne(NotificationRow, {
    id: req.id as never,
    recipientUserId: a.userID as never,
  });
  if (!n) throw coded.notFound("notifications_notification_not_found", "notification not found");
  if (!n.actions.some((x) => x.kind === req.action))
    throw coded.invalidArgument(
      "notifications_that_action_is_not_offered_here",
      "That action isn't offered here",
    );
  n.actedWith = req.action;
  n.readAt ??= new Date();
  await em.flush();
  return noteWire(n);
}
