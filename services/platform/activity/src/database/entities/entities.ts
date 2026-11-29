import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/* activity's tables (see migrations/1_activity.up.sql). */

const ts = () => p.datetime().columnType("timestamptz");

export interface MentionJson {
  userId: string;
  name: string;
}

export interface AttachmentJson {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
}

/** Where a board comment is pinned (X.76): a point in board metres, optionally an element. */
export interface AnchorJson {
  elementId: string | null;
  x: number;
  y: number;
}

export const CommentRow = defineEntity({
  name: "CommentRow",
  tableName: "activity_comments",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("activityComment"),
    ...tenantColumns(),
    entityType: p.text(),
    entityId: p.text(),
    /** The top-level comment this replies to (one level of replies). */
    parentId: publicIdRef("activityComment").nullable(),
    authorUserId: publicIdRef("user"),
    authorName: p.text(),
    body: p.text(),
    mentions: p.json<MentionJson[]>(),
    attachments: p.json<AttachmentJson[]>(),
    /** Board comments only: the pin on the board (null elsewhere and on replies). */
    anchor: p.json<AnchorJson>().nullable(),
    pinnedAt: ts().nullable(),
    pinnedBy: p.text().nullable(),
    resolvedAt: ts().nullable(),
    resolvedBy: p.text().nullable(),
    editedAt: ts().nullable(),
    deletedAt: ts().nullable(),
    createdAt: ts(),
  },
});

export const ReactionRow = defineEntity({
  name: "ReactionRow",
  tableName: "activity_reactions",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    commentId: publicIdRef("activityComment"),
    userId: publicIdRef("user"),
    emoji: p.text(),
    createdAt: ts(),
  },
});

export const RecordRefRow = defineEntity({
  name: "RecordRefRow",
  tableName: "record_refs",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    recordType: p.text(),
    publicId: p.text(),
    seq: p.integer(),
    createdAt: ts(),
  },
});

export const RecordQrRow = defineEntity({
  name: "RecordQrRow",
  tableName: "record_qr_tokens",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("recordQr"),
    ...tenantColumns(),
    recordType: p.text(),
    publicId: p.text(),
    createdBy: publicIdRef("user"),
    createdByName: p.text(),
    createdAt: ts(),
    revokedAt: ts().nullable(),
    revokedBy: p.text().nullable(),
  },
});

export const ENTITIES = [CommentRow, ReactionRow, RecordRefRow, RecordQrRow];

export type Comment = InferEntity<typeof CommentRow>;
export type RecordQr = InferEntity<typeof RecordQrRow>;
