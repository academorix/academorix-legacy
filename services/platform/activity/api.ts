import {
  ACTIVITY_MAX_BODY,
  ACTIVITY_MAX_MENTIONS,
  ACTIVITY_REACTIONS,
  isRecordType,
  mentionedUserIds,
  type RecordType,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { randomUUID } from "node:crypto";
import { files } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { CommentRow, ReactionRow, type AttachmentJson, type Comment } from "./entities";
import { mentionablePeople, notifyMentions, type MentionablePerson } from "./notify";
import { getOrm } from "./orm";
import { ensureRefs, recordOf } from "./records";

/*
 * Activity (spec 056 §14, D10): one thread per record — comments with one level of replies,
 * mentions, attachments (files service, purpose `activity_attachment`), reactions from a fixed
 * set, edit (author), delete (author, or owner / admin), resolve and pin (anyone who can read).
 *
 *   GET  /activity/records/:entityType/:entityId           newest threads first, cursor-paged
 *   POST /activity/records/:entityType/:entityId/comments  add a comment or a reply
 *   PATCH /activity/comments/:id                           edit the body (author only)
 *   PUT  /activity/comments/:id/state                      resolve | reopen | pin | unpin | delete
 *   PUT  /activity/comments/:id/reactions                  set one reaction on / off (idempotent)
 *   GET  /activity/mentionable                             who a comment can mention
 *
 * Readers: members with `console.workspace` granted at the academy root. A record is its type +
 * public id; this service never reads the record itself, so it can't tell which branch a record
 * sits in — a branch-limited grant would otherwise reach another branch's threads (bodies may
 * name a child). Until the owners expose a per-record read check, Activity is root-only. Every write is audited with ids only —
 * a body never enters the audit log or a notification.
 */

export interface CommentWire {
  id: string;
  entityType: string;
  entityId: string;
  parentId: string | null;
  author: { userId: string; name: string };
  /** '' once deleted. Mentions are written `@[Name](usr_…)`. */
  body: string;
  mentions: MentionablePerson[];
  attachments: AttachmentJson[];
  reactions: { emoji: string; count: number; mine: boolean }[];
  pinnedAt: string | null;
  pinnedBy: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  editedAt: string | null;
  deleted: boolean;
  createdAt: string;
  canEdit: boolean;
  canDelete: boolean;
}

export interface ActivityPageWire {
  displayId: string;
  /** Pinned top-level comments (first page only), whatever their age. */
  pinned: CommentWire[];
  /** Top-level comments, newest first, each followed by nothing — replies are in `replies`. */
  comments: CommentWire[];
  /** Replies to the comments on this page (and to the pinned ones), oldest first. */
  replies: CommentWire[];
  nextCursor: string | null;
  canModerate: boolean;
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";
const reader = (a: AuthData) => requirePermission(a, "console.workspace", rootOf(a));
const moderator = (a: AuthData) => can(a, "settings.tenant.edit", rootOf(a));

function entity(entityType: string, entityId: string): RecordType {
  if (!isRecordType(entityType)) throw APIError.invalidArgument("unknown record type");
  if (recordOf(entityId) !== entityType)
    throw APIError.invalidArgument("the id is not of that record type");
  return entityType;
}

async function wires(em: EntityManager, a: AuthData, rows: Comment[]): Promise<CommentWire[]> {
  const ids = rows.map((r) => r.id);
  const reactions = ids.length ? await em.find(ReactionRow, { commentId: { $in: ids } }) : [];
  const mod = moderator(a);
  return rows.map((r) => {
    const mine = reactions.filter((x) => x.commentId === r.id);
    const counts = new Map<string, { count: number; mine: boolean }>();
    for (const x of mine) {
      const c = counts.get(x.emoji) ?? { count: 0, mine: false };
      c.count++;
      if (x.userId === a.userID) c.mine = true;
      counts.set(x.emoji, c);
    }
    const deleted = !!r.deletedAt;
    const author = r.authorUserId === a.userID;
    return {
      id: r.id,
      entityType: r.entityType,
      entityId: r.entityId,
      parentId: r.parentId ?? null,
      author: { userId: r.authorUserId, name: r.authorName },
      body: deleted ? "" : r.body,
      mentions: deleted ? [] : r.mentions,
      attachments: deleted ? [] : r.attachments,
      reactions: ACTIVITY_REACTIONS.filter((e) => counts.has(e)).map((e) => ({
        emoji: e,
        ...counts.get(e)!,
      })),
      pinnedAt: r.pinnedAt?.toISOString() ?? null,
      pinnedBy: r.pinnedBy ?? null,
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
      resolvedBy: r.resolvedBy ?? null,
      editedAt: r.editedAt?.toISOString() ?? null,
      deleted,
      createdAt: r.createdAt.toISOString(),
      canEdit: author && !deleted,
      canDelete: (author || mod) && !deleted,
    };
  });
}

const encodeCursor = (r: Comment) =>
  Buffer.from(`${r.createdAt.toISOString()}|${r.id}`).toString("base64url");
function decodeCursor(c: string): { at: Date; id: string } {
  const [at, id] = Buffer.from(c, "base64url").toString("utf8").split("|");
  const d = new Date(at ?? "");
  if (!id || Number.isNaN(d.getTime())) throw APIError.invalidArgument("invalid cursor");
  fromPublicId("activityComment", id);
  return { at: d, id };
}

export const recordActivity = api(
  { expose: true, auth: true, method: "GET", path: "/activity/records/:entityType/:entityId" },
  async (req: {
    entityType: string;
    entityId: string;
    cursor?: Query<string, "cursor">;
    limit?: Query<number, "limit">;
  }): Promise<ActivityPageWire> =>
    guard(async () => {
      const a = tenantCaller();
      reader(a);
      const type = entity(req.entityType, req.entityId);
      const limit = Math.min(Math.max(1, Math.trunc(req.limit ?? 30)), 100);
      const after = req.cursor ? decodeCursor(req.cursor) : null;
      return withTenant(await getOrm(), a, async (em) => {
        const where = { entityType: type, entityId: req.entityId, parentId: null };
        const page = await em.find(
          CommentRow,
          after
            ? {
                ...where,
                $or: [
                  { createdAt: { $lt: after.at } },
                  { createdAt: after.at, id: { $lt: after.id as never } },
                ],
              }
            : where,
          { orderBy: { createdAt: "desc", id: "desc" }, limit: limit + 1 },
        );
        const more = page.length > limit;
        const top = page.slice(0, limit);
        const pinned = after
          ? []
          : await em.find(
              CommentRow,
              { ...where, pinnedAt: { $ne: null }, deletedAt: null },
              { orderBy: { pinnedAt: "desc" } },
            );
        const parents = [...new Set([...top, ...pinned].map((r) => r.id))];
        const replies = parents.length
          ? await em.find(
              CommentRow,
              { parentId: { $in: parents } },
              { orderBy: { createdAt: "asc", id: "asc" } },
            )
          : [];
        const ref = (await ensureRefs(em, a.tenantID, [req.entityId])).get(req.entityId)!;
        return {
          displayId: ref.displayId,
          pinned: await wires(em, a, pinned),
          comments: await wires(em, a, top),
          replies: await wires(em, a, replies),
          nextCursor: more ? encodeCursor(top[top.length - 1]!) : null,
          canModerate: moderator(a),
        };
      });
    }),
);

export const mentionable = api(
  { expose: true, auth: true, method: "GET", path: "/activity/mentionable" },
  async (): Promise<{ people: MentionablePerson[] }> =>
    guard(async () => {
      reader(tenantCaller());
      return { people: await mentionablePeople() };
    }),
);

function cleanBody(body: string | undefined): string {
  const b = (body ?? "").trim();
  if (!b) throw APIError.invalidArgument("Write a comment first");
  if (b.length > ACTIVITY_MAX_BODY)
    throw APIError.invalidArgument(`Keep a comment under ${ACTIVITY_MAX_BODY} characters`);
  return b;
}

async function resolveMentions(body: string, authorId: string): Promise<MentionablePerson[]> {
  const ids = mentionedUserIds(body).filter((id) => id !== authorId);
  if (ids.length > ACTIVITY_MAX_MENTIONS)
    throw APIError.invalidArgument(`Mention at most ${ACTIVITY_MAX_MENTIONS} people`);
  if (!ids.length) return [];
  // Only members who can read the activity can be mentioned; anyone else is dropped.
  const people = new Map((await mentionablePeople()).map((p) => [p.userId, p]));
  return ids.map((id) => people.get(id)).filter((p): p is MentionablePerson => !!p);
}

const auditTarget = (r: Comment) => ({
  type: "comment",
  id: r.id,
  parent: { type: r.entityType, id: r.entityId },
  athleteId: r.entityType === "athlete" ? r.entityId : null,
  eventId: r.entityType === "session" ? r.entityId : null,
});

export const addComment = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/activity/records/:entityType/:entityId/comments",
  },
  async (req: {
    entityType: string;
    entityId: string;
    idempotencyKey: Header<"Idempotency-Key">;
    body: string;
    parentId?: string | null;
    /** File ids uploaded with purpose `activity_attachment` (≤ 5). */
    attachments?: string[];
  }): Promise<CommentWire> =>
    guard(async () => {
      const a = tenantCaller();
      reader(a);
      const type = entity(req.entityType, req.entityId);
      const body = cleanBody(req.body);
      const fileIds = [...new Set(req.attachments ?? [])];
      if (fileIds.length > 5) throw APIError.invalidArgument("Attach at most 5 files");
      for (const f of fileIds) fromPublicId("file", f);
      if (req.parentId) fromPublicId("activityComment", req.parentId);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "addComment", key: req.idempotencyKey },
        async () => {
          const mentions = await resolveMentions(body, a.userID);
          const id = newPublicId("activityComment");
          const orm = await getOrm();
          if (req.parentId) {
            const parent = await withTenant(orm, a, (em) =>
              em.findOne(CommentRow, { id: req.parentId as never }),
            );
            if (!parent || parent.entityId !== req.entityId)
              throw APIError.notFound("comment not found");
            if (parent.parentId) throw APIError.invalidArgument("Reply to the first comment");
          }
          if (fileIds.length) {
            const info = (await files.fileInfo({ fileIds })).files;
            if (
              info.length !== fileIds.length ||
              info.some((f) => f.purpose !== "activity_attachment")
            )
              throw APIError.invalidArgument("Upload the file for this activity");
          }
          // Only the caller's own uploads attach (files checks); readers come from the purpose.
          const attached = fileIds.length
            ? (await files.attachFiles({ fileIds, ownerId: id, readers: [] })).files
            : [];
          const { wire, saved, displayId } = await withTenant(orm, a, async (em) => {
            const row = em.create(CommentRow, {
              id,
              tenantId: a.tenantID as never,
              entityType: type,
              entityId: req.entityId,
              parentId: (req.parentId ?? null) as never,
              authorUserId: a.userID as never,
              authorName: a.displayName,
              body,
              mentions,
              attachments: attached.map((f) => ({
                id: f.id,
                name: f.name,
                mime: f.mime,
                sizeBytes: f.sizeBytes,
              })),
              pinnedAt: null,
              pinnedBy: null,
              resolvedAt: null,
              resolvedBy: null,
              editedAt: null,
              deletedAt: null,
              createdAt: new Date(),
            });
            await em.flush();
            const ref = (await ensureRefs(em, a.tenantID, [req.entityId])).get(req.entityId)!;
            return { wire: (await wires(em, a, [row]))[0]!, saved: row, displayId: ref.displayId };
          });
          await recordAudit(a, a.tenantID, {
            action: "comment.created",
            scopePath: rootOf(a),
            target: auditTarget(saved),
            changes: [
              { field: "mentions", after: mentions.length, class: "internal" },
              { field: "attachments", after: attached.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await notifyMentions({
            commentId: id,
            entityType: type,
            entityId: req.entityId,
            displayId,
            authorName: a.displayName,
            recipients: mentions.map((m) => m.userId),
          });
          return wire;
        },
      );
    }),
);

async function inComment<T>(
  a: AuthData & { tenantID: string },
  id: string,
  fn: (em: EntityManager, row: Comment) => Promise<T>,
): Promise<T> {
  fromPublicId("activityComment", id);
  return withTenant(await getOrm(), a, async (em) => {
    const row = await em.findOne(CommentRow, { id: id as never });
    if (!row) throw APIError.notFound("comment not found");
    return fn(em, row);
  });
}

export const editComment = api(
  { expose: true, auth: true, method: "PATCH", path: "/activity/comments/:id" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
    body: string;
  }): Promise<CommentWire> =>
    guard(async () => {
      const a = tenantCaller();
      reader(a);
      const body = cleanBody(req.body);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "editComment", key: req.idempotencyKey },
        async () => {
          const mentions = await resolveMentions(body, a.userID);
          const { wire, saved, added } = await inComment(a, req.id, async (em, row) => {
            if (row.authorUserId !== a.userID)
              throw APIError.permissionDenied("Only the author can edit a comment");
            if (row.deletedAt) throw APIError.failedPrecondition("This comment was deleted");
            const before = new Set(row.mentions.map((m) => m.userId));
            row.body = body;
            row.mentions = mentions;
            row.editedAt = new Date();
            await em.flush();
            const ref = (await ensureRefs(em, a.tenantID, [row.entityId])).get(row.entityId)!;
            return {
              wire: (await wires(em, a, [row]))[0]!,
              saved: row,
              added: { ids: mentions.filter((m) => !before.has(m.userId)), ref: ref.displayId },
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "comment.updated",
            scopePath: rootOf(a),
            target: auditTarget(saved),
            idempotencyKey: req.idempotencyKey,
          });
          await notifyMentions({
            commentId: saved.id,
            entityType: saved.entityType,
            entityId: saved.entityId,
            displayId: added.ref,
            authorName: a.displayName,
            recipients: added.ids.map((m) => m.userId),
          });
          return wire;
        },
      );
    }),
);

const STATE_ACTIONS = ["resolve", "reopen", "pin", "unpin", "delete"] as const;
type StateAction = (typeof STATE_ACTIONS)[number];
const STATE_AUDIT = {
  resolve: "comment.resolved",
  reopen: "comment.reopened",
  pin: "comment.pinned",
  unpin: "comment.unpinned",
  delete: "comment.deleted",
} as const;

export const setCommentState = api(
  { expose: true, auth: true, method: "PUT", path: "/activity/comments/:id/state" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
    action: string;
  }): Promise<CommentWire> =>
    guard(async () => {
      const a = tenantCaller();
      reader(a);
      if (!(STATE_ACTIONS as readonly string[]).includes(req.action))
        throw APIError.invalidArgument("unknown action");
      const action = req.action as StateAction;
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "setCommentState", key: req.idempotencyKey },
        async () => {
          const { wire, saved, changed, hadFiles } = await inComment(a, req.id, async (em, row) => {
            if (row.deletedAt) throw APIError.failedPrecondition("This comment was deleted");
            const withFiles = action === "delete" && row.attachments.length > 0;
            const now = new Date();
            let didChange = false;
            if (action === "delete") {
              if (row.authorUserId !== a.userID && !moderator(a))
                throw APIError.permissionDenied("Only the author or an admin can delete it");
              row.deletedAt = now;
              row.body = "";
              row.mentions = [];
              row.attachments = [];
              row.pinnedAt = null;
              row.pinnedBy = null;
              didChange = true;
            } else if (action === "resolve" || action === "reopen") {
              if (row.parentId) throw APIError.invalidArgument("Resolve the first comment");
              didChange = (action === "resolve") !== !!row.resolvedAt;
              row.resolvedAt = action === "resolve" ? (row.resolvedAt ?? now) : null;
              row.resolvedBy = action === "resolve" ? (row.resolvedBy ?? a.displayName) : null;
            } else {
              if (row.parentId) throw APIError.invalidArgument("Pin the first comment");
              didChange = (action === "pin") !== !!row.pinnedAt;
              row.pinnedAt = action === "pin" ? (row.pinnedAt ?? now) : null;
              row.pinnedBy = action === "pin" ? (row.pinnedBy ?? a.displayName) : null;
            }
            await em.flush();
            return {
              wire: (await wires(em, a, [row]))[0]!,
              saved: row,
              changed: didChange,
              hadFiles: withFiles,
            };
          });
          // A deleted comment's files go with it: no one can download them afterwards.
          if (hadFiles)
            await files.removeOwnedFiles({ ownerId: saved.id, purpose: "activity_attachment" });
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: STATE_AUDIT[action],
              scopePath: rootOf(a),
              target: auditTarget(saved),
              idempotencyKey: req.idempotencyKey,
            });
          return wire;
        },
      );
    }),
);

export const setReaction = api(
  { expose: true, auth: true, method: "PUT", path: "/activity/comments/:id/reactions" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
    emoji: string;
    on: boolean;
  }): Promise<CommentWire> =>
    guard(async () => {
      const a = tenantCaller();
      reader(a);
      if (!(ACTIVITY_REACTIONS as readonly string[]).includes(req.emoji))
        throw APIError.invalidArgument("unknown reaction");
      // Setting a reaction on / off is idempotent by nature (one row per user × emoji); two
      // concurrent toggles meet at the unique index, so each is a single conflict-safe statement.
      return inComment(a, req.id, async (em, row) => {
        if (row.deletedAt) throw APIError.failedPrecondition("This comment was deleted");
        if (req.on)
          await em.execute(
            `INSERT INTO activity_reactions (id, tenant_id, comment_id, user_id, emoji, created_at)
             VALUES (?, ?, ?, ?, ?, now())
             ON CONFLICT (tenant_id, comment_id, user_id, emoji) DO NOTHING`,
            [
              randomUUID(),
              fromPublicId("tenant", a.tenantID),
              fromPublicId("activityComment", row.id),
              fromPublicId("user", a.userID),
              req.emoji,
            ],
          );
        else
          await em.nativeDelete(ReactionRow, {
            commentId: row.id,
            userId: a.userID as never,
            emoji: req.emoji,
          });
        return (await wires(em, a, [row]))[0]!;
      });
    }),
);
