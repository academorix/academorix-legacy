// Academorix file contract:
// Purpose: field classes, part of this unit.
// Boundary: what field-classes declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of messaging's entities (platform foundations F7, wave 1: data
 * and a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name. Message bodies, edits, attachments and link previews are `special` (they are
 * safeguarding evidence); names are `personal`; the thread subject is free text a person typed,
 * so it is `personal`; the escalation reference on a report points at a safeguarding concern,
 * so it is `special`.
 */
export const FIELD_CLASSES = defineFieldClasses({
  ThreadRow: {
    id: "internal",
    tenantId: "internal",
    kind: "internal",
    subject: "personal",
    athleteIds: "internal",
    audience: "internal",
    repliesAllowed: "internal",
    replyToThreadId: "internal",
    involvesMinor: "internal",
    createdBy: "internal",
    createdAt: "internal",
    lastMessageAt: "internal",
    retainUntil: "internal",
  },
  MemberRow: {
    threadId: "internal",
    userId: "internal",
    tenantId: "internal",
    kind: "internal",
    name: "personal",
    addedBy: "internal",
    minor: "internal",
    lastReadAt: "internal",
    deliveredAt: "internal",
    mutedUntil: "internal",
    pinnedAt: "internal",
    archivedAt: "internal",
  },
  MessageRow: {
    id: "internal",
    tenantId: "internal",
    threadId: "internal",
    senderUserId: "internal",
    senderKind: "internal",
    senderName: "personal",
    body: "special",
    attachments: "special",
    mentions: "internal",
    replyToMessageId: "internal",
    sentAt: "internal",
    retainUntil: "internal",
  },
  HiddenRow: {
    messageId: "internal",
    userId: "internal",
    tenantId: "internal",
    at: "internal",
  },
  ReportRow: {
    messageId: "internal",
    userId: "internal",
    tenantId: "internal",
    at: "internal",
    concernRef: "special",
  },
  EditRow: {
    id: "internal",
    messageId: "internal",
    tenantId: "internal",
    body: "special",
    editedAt: "internal",
    retainUntil: "internal",
  },
  ReactionRow: {
    messageId: "internal",
    userId: "internal",
    emoji: "internal",
    tenantId: "internal",
    at: "internal",
  },
  MessageReadRow: {
    messageId: "internal",
    userId: "internal",
    tenantId: "internal",
    readAt: "internal",
    retainUntil: "internal",
  },
  LinkRow: {
    id: "internal",
    messageId: "internal",
    threadId: "internal",
    tenantId: "internal",
    position: "internal",
    url: "special",
    host: "special",
    title: "special",
    description: "special",
    siteName: "special",
    imageFileId: "internal",
    fetchedAt: "internal",
    retainUntil: "internal",
  },
});
