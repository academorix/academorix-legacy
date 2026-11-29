/**
 * Record identity + Activity (spec 056 §14, §16; D8, D10) — the contract of `services/platform/activity`.
 *
 * - Display ids: `ATH-000123`, per tenant and record type, assigned on first show. Copy ID,
 *   `/r/<display id>` URLs and ⌘K resolve through `resolveRecordRef`.
 * - QR codes encode an opaque, revocable token (`RecordQrToken.token`) — never an id or
 *   personal data; `resolveRecordQr` turns a scanned token back into the record.
 * - Activity: comments with one level of replies, mentions (`@[Name](usr_…)` in the body),
 *   attachments (files uploaded with purpose `activity_attachment`), reactions from
 *   `ACTIVITY_REACTIONS`, edit / delete / resolve / pin. Readers hold `console.workspace`; a
 *   Coach Studio `board` thread is also open to whoever can read that board, and its top-level
 *   comments may carry an `anchor` (a pin on the board, X.76).
 */
import type { ActivityReaction, Iso, RecordType } from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

export interface RecordRef {
  type: RecordType;
  publicId: string;
  displayId: string;
}

export interface RecordQrToken {
  id: string;
  /** What the QR code encodes. */
  token: string;
  type: RecordType;
  publicId: string;
  displayId: string;
  createdAt: Iso;
  createdByName: string;
}

export interface ActivityPerson {
  userId: string;
  name: string;
}

export interface ActivityAttachment {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
}

/** Where a board comment is pinned (X.76): board metres, optionally the element it is about. */
export interface ActivityAnchor {
  elementId: string | null;
  x: number;
  y: number;
}

export interface ActivityComment {
  id: string;
  entityType: RecordType;
  entityId: string;
  parentId: string | null;
  author: ActivityPerson;
  /** '' once deleted. */
  body: string;
  mentions: readonly ActivityPerson[];
  attachments: readonly ActivityAttachment[];
  /** Board comments only: the pin; null elsewhere and on replies. */
  anchor: ActivityAnchor | null;
  reactions: readonly { emoji: ActivityReaction; count: number; mine: boolean }[];
  pinnedAt: Iso | null;
  pinnedBy: string | null;
  resolvedAt: Iso | null;
  resolvedBy: string | null;
  editedAt: Iso | null;
  deleted: boolean;
  createdAt: Iso;
  canEdit: boolean;
  canDelete: boolean;
}

export interface ActivityPage {
  displayId: string;
  /** Pinned top-level comments (first page only). */
  pinned: readonly ActivityComment[];
  /** Top-level comments, newest first. */
  comments: readonly ActivityComment[];
  /** Replies to this page's (and the pinned) comments, oldest first. */
  replies: readonly ActivityComment[];
  nextCursor: string | null;
  canModerate: boolean;
}

export type ActivityCommentAction = "resolve" | "reopen" | "pin" | "unpin" | "delete";

/** Where the app runs, for the activity ping (ANALYTICS.md `comm.app_active_families`). */
export type AppSurface = "mobile" | "console" | "web";

export interface ActivityApi {
  /**
   * Best-effort "the signed-in app is open" ping: one row per member, surface and day. Who and
   * which academy come from the session, never the request. Callers ignore a failure.
   */
  appPing(surface: AppSurface): Promise<{ ok: true }>;
  /** Display ids for up to 100 records (assigned on first show). */
  recordRefs(publicIds: readonly string[]): Promise<readonly RecordRef[]>;
  /** `ATH-000123` → the record, or `not_found`. */
  resolveRecordRef(displayId: string): Promise<RecordRef>;
  recordQrTokens(publicId: string): Promise<readonly RecordQrToken[]>;
  issueRecordQr(input: Idempotent & { publicId: string }): Promise<RecordQrToken>;
  revokeRecordQr(input: Idempotent & { id: string }): Promise<RecordQrToken>;
  /** A scanned token → the record; `not_found` when forged, revoked or another academy's. */
  resolveRecordQr(token: string): Promise<RecordRef>;

  recordActivity(input: {
    entityType: RecordType;
    entityId: string;
    cursor?: string | null;
    limit?: number;
  }): Promise<ActivityPage>;
  addActivityComment(
    input: Idempotent & {
      entityType: RecordType;
      entityId: string;
      body: string;
      parentId?: string | null;
      /** File ids uploaded with purpose `activity_attachment`. */
      attachments?: readonly string[];
      /** Board comments only (top level): pin it to a point / an element of the board. */
      anchor?: ActivityAnchor | null;
    },
  ): Promise<ActivityComment>;
  editActivityComment(input: Idempotent & { id: string; body: string }): Promise<ActivityComment>;
  setActivityCommentState(
    input: Idempotent & { id: string; action: ActivityCommentAction },
  ): Promise<ActivityComment>;
  setActivityReaction(
    input: Idempotent & { id: string; emoji: ActivityReaction; on: boolean },
  ): Promise<ActivityComment>;
  /**
   * Who a comment can mention (members who can read the thread), by name. With a record, the
   * people who can read that record's Activity (on a board: its coaches too).
   */
  activityMentionable(record?: {
    entityType: RecordType;
    entityId: string;
  }): Promise<readonly ActivityPerson[]>;
}
