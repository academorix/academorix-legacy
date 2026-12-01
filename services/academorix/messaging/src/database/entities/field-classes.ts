/**
 * The data class of every field of messaging's entities (F7), the held inbound replies and their
 * automatic-reply time included (ACA-2889 and its follow-up).
 */
import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of messaging's entities (platform foundations F7, wave 1: data
 * and a report; nothing reads it at run time). Read by `packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs` into
 * `apps/academorix/docs/src/internal/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name. Message bodies, edits, attachments and link previews are `special` (they are
 * safeguarding evidence); names are `personal`; the thread subject is free text a person typed,
 * so it is `personal`; the escalation reference on a report points at a safeguarding concern,
 * so it is `special`. A held inbound reply's body (DeadLetterRow, ACA-2889) is a message body
 * not yet delivered, so it is `special` too; the time its sender was answered automatically
 * (`autoRepliedAt`, the follow-up) is a time only, `internal`.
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
  DeadLetterRow: {
    id: "internal",
    tenantId: "internal",
    channel: "internal",
    providerMessageId: "internal",
    threadId: "internal",
    senderUserId: "internal",
    body: "special",
    receivedAt: "internal",
    heldAt: "internal",
    replayedAt: "internal",
    retainUntil: "internal",
    autoRepliedAt: "internal",
  },
});
