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

export const ENTITIES = [
  ThreadRow,
  MemberRow,
  MessageRow,
  HiddenRow,
  ReportRow,
  EditRow,
  ReactionRow,
  MessageReadRow,
];
export type Thread = InferEntity<typeof ThreadRow>;
export type Member = InferEntity<typeof MemberRow>;
export type Message = InferEntity<typeof MessageRow>;
