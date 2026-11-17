import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of activity's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * Comment bodies, author names, mentions and attachment metadata are personal (AGENTS.md: a
 * comment may name a child or a parent); everything else is ids, kinds and timestamps.
 */
export const FIELD_CLASSES = defineFieldClasses({
  CommentRow: {
    id: "internal",
    tenantId: "internal",
    entityType: "internal",
    entityId: "internal",
    parentId: "internal",
    authorUserId: "internal",
    authorName: "personal",
    body: "personal",
    mentions: "personal",
    attachments: "personal",
    anchor: "internal",
    pinnedAt: "internal",
    pinnedBy: "internal",
    resolvedAt: "internal",
    resolvedBy: "internal",
    editedAt: "internal",
    deletedAt: "internal",
    createdAt: "internal",
  },
  ReactionRow: {
    id: "internal",
    tenantId: "internal",
    commentId: "internal",
    userId: "internal",
    emoji: "internal",
    createdAt: "internal",
  },
  RecordRefRow: {
    id: "internal",
    tenantId: "internal",
    recordType: "internal",
    publicId: "internal",
    seq: "internal",
    createdAt: "internal",
  },
  RecordQrRow: {
    id: "internal",
    tenantId: "internal",
    recordType: "internal",
    publicId: "internal",
    createdBy: "internal",
    createdByName: "personal",
    createdAt: "internal",
    revokedAt: "internal",
    revokedBy: "internal",
  },
});
