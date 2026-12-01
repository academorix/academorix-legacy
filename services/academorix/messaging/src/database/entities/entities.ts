/**
 * messaging's MikroORM entities: threads, their members, messages and what hangs off a message
 * (hidden marks, reports, edits, reactions, first reads, link previews), and the inbound replies
 * held while the `messages` module is closed (ACA-2889; with the automatic reply's time, its
 * follow-up). Every table is tenant-owned (RLS ENABLE + FORCE, migrations/); `tenantFilters()`
 * scopes every query to the academy of the transaction.
 */
import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");

export interface AudienceJson {
  kind: string;
  teamId?: string;
  label: string;
}

export interface AttachmentJson {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  sha256: string | null;
  storage: string;
  url: string | null;
  uploadedBy: string;
  uploadedAt: string;
  /** Voice notes only: the recording's length in whole seconds. */
  durationSeconds?: number | null;
}

export const ThreadRow = defineEntity({
  name: "ThreadRow",
  tableName: "threads",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("thread"),
    ...tenantColumns(),
    kind: p.text(),
    subject: p.text(),
    athleteIds: p.array().columnType("text[]").defaultRaw("'{}'"),
    audience: p.json<AudienceJson | null>().nullable(),
    repliesAllowed: p.boolean(),
    replyToThreadId: publicIdRef("thread").nullable(),
    involvesMinor: p.boolean(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    lastMessageAt: ts(),
    retainUntil: ts(),
  },
});

export const MemberRow = defineEntity({
  name: "MemberRow",
  tableName: "thread_members",
  filters: tenantFilters(),
  properties: {
    threadId: publicIdPk("thread").fieldName("thread_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    kind: p.text(),
    name: p.text(),
    addedBy: p.text(),
    minor: p.boolean(),
    lastReadAt: ts().nullable(),
    /** The last time one of the member's devices received the thread's messages (2.70). */
    deliveredAt: ts().nullable(),
    mutedUntil: ts().nullable(),
    pinnedAt: ts().nullable(),
    archivedAt: ts().nullable(),
  },
});

export const MessageRow = defineEntity({
  name: "MessageRow",
  tableName: "messages",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("message"),
    ...tenantColumns(),
    threadId: publicIdRef("thread"),
    senderUserId: publicIdRef("user"),
    senderKind: p.text(),
    senderName: p.text(),
    body: p.text(),
    attachments: p.json<AttachmentJson[]>().defaultRaw("'[]'"),
    mentions: p.array().columnType("uuid[]").defaultRaw("'{}'"),
    replyToMessageId: publicIdRef("message").nullable(),
    sentAt: ts(),
    retainUntil: ts(),
  },
});

export const HiddenRow = defineEntity({
  name: "HiddenRow",
  tableName: "message_hidden",
  filters: tenantFilters(),
  properties: {
    messageId: publicIdPk("message").fieldName("message_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    at: ts(),
  },
});

export const ReportRow = defineEntity({
  name: "ReportRow",
  tableName: "message_reports",
  filters: tenantFilters(),
  properties: {
    messageId: publicIdPk("message").fieldName("message_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    at: ts(),
    concernRef: p.text(),
  },
});

/** Append-only revisions (the original body stays on `messages`); purged with the message. */
export const EditRow = defineEntity({
  name: "EditRow",
  tableName: "message_edits",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    messageId: publicIdRef("message"),
    ...tenantColumns(),
    body: p.text(),
    editedAt: ts(),
    retainUntil: ts(),
  },
});

export const ReactionRow = defineEntity({
  name: "ReactionRow",
  tableName: "message_reactions",
  filters: tenantFilters(),
  properties: {
    messageId: publicIdPk("message").fieldName("message_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    emoji: p.text().primary(),
    ...tenantColumns(),
    at: ts(),
  },
});

/** Row 2.20: the first time a member read a message (never the sender); see migration 6. */
export const MessageReadRow = defineEntity({
  name: "MessageReadRow",
  tableName: "message_reads",
  filters: tenantFilters(),
  properties: {
    messageId: publicIdPk("message").fieldName("message_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    readAt: ts(),
    retainUntil: ts(),
  },
});

/** The preview of an https link in a message (2.70); replaced on an edit, purged with it. */
export const LinkRow = defineEntity({
  name: "LinkRow",
  tableName: "message_links",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    messageId: publicIdRef("message"),
    threadId: publicIdRef("thread"),
    ...tenantColumns(),
    position: p.integer(),
    url: p.text(),
    host: p.text(),
    title: p.text(),
    description: p.text().nullable(),
    siteName: p.text().nullable(),
    /** A `link_preview` file in the academy's private bucket; never a third-party URL. */
    imageFileId: publicIdRef("file").nullable(),
    fetchedAt: ts(),
    retainUntil: ts(),
  },
});

/**
 * An inbound reply held while the `messages` module was closed for the academy (ACA-2889, see
 * migration 9 and inbound-replay.ts). `id` is the id it takes as a message when it is replayed;
 * `body` is cleared once it is (the message row is then the evidence); `providerMessageId` stays
 * until `retainUntil`, so a redelivery is never appended twice. Never read by an endpoint.
 */
export const DeadLetterRow = defineEntity({
  name: "DeadLetterRow",
  tableName: "inbound_dead_letters",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("message"),
    ...tenantColumns(),
    /** The channel the reply came in on (`whatsapp`). */
    channel: p.text(),
    /** The provider's message id as the inbound event carries it (`whatsapp:<id or hash>`). */
    providerMessageId: p.text(),
    /** The sender's direct thread chosen when the reply arrived. */
    threadId: publicIdRef("thread").nullable(),
    senderUserId: publicIdRef("user"),
    /** The reply's text until it is replayed, then null. */
    body: p.text().nullable(),
    receivedAt: ts(),
    heldAt: ts(),
    replayedAt: ts().nullable(),
    retainUntil: ts(),
    /** When this hold decided its sender's automatic reply (ACA-2889 follow-up); else null. */
    autoRepliedAt: ts().nullable(),
  },
});

export const ENTITIES = [
  ThreadRow,
  MemberRow,
  MessageRow,
  HiddenRow,
  ReportRow,
  EditRow,
  ReactionRow,
  MessageReadRow,
  LinkRow,
  DeadLetterRow,
];
export type Thread = InferEntity<typeof ThreadRow>;
export type Member = InferEntity<typeof MemberRow>;
export type Message = InferEntity<typeof MessageRow>;
export type Link = InferEntity<typeof LinkRow>;
export type DeadLetter = InferEntity<typeof DeadLetterRow>;
