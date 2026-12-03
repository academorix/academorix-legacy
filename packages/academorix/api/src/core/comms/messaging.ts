/**
 * Messaging (M10) — the API contract. Threads between staff and guardians / adult
 * athletes under the safeguarding rules (`@academorix/domain` messaging):
 *
 * - staff + a minor ⇒ a guardian is copied automatically; families never message each other;
 * - staff can't delete; families may hide a message from their own view;
 * - team broadcasts reach guardians of minors and adult athletes; replies go privately;
 * - group and team conversations (2.70): staff-led, every member sees every reply;
 * - sent / delivered / read per member, attachments are file slots (a voice note is one),
 *   link previews fetched by the server, notifications honour quiet hours;
 * - "Report this message" raises a safeguarding concern routed to the DSL.
 *
 * Permissions (`@academorix/iam`): `messages.send` (staff), `messages.broadcast`,
 * `messages.reply` (guardians / athletes), `messages.oversee` (DSL, restricted — every
 * thread in scope, each read logged). Tenant and sender come from the session.
 */
import type {
  AvatarConfigWire,
  BroadcastAudience,
  DeliveryState,
  FileDraft,
  Id,
  Iso,
  LinkPreview,
  MuteChoice,
  ParticipantKind,
  QuickReactionsView,
  CrestReactionView,
  ReactionSummary,
  Receipt,
  ReplyQuote,
  StoredFile,
  ThreadKind,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

export interface ThreadMemberView {
  userId: Id<"user">;
  name: string;
  kind: ParticipantKind;
  /** Copied automatically because an athlete under 18 is in the thread. */
  copied: boolean;
  /** "Adam's guardian", "Head coach · U10 Boys". */
  detail: string;
  /** The member's character avatar (preset ids); absent / null = their default. */
  avatar?: AvatarConfigWire | null;
}

export interface ThreadSummary {
  id: Id<"thread">;
  kind: ThreadKind;
  subject: string;
  audience: BroadcastAudience | null;
  members: readonly ThreadMemberView[];
  athletes: readonly { id: Id<"athlete">; name: string }[];
  lastMessage: { preview: string; senderName: string; sentAt: Iso } | null;
  unread: number;
  involvesMinor: boolean;
  /** Null when the caller may post; otherwise why not ("Replies go privately…"). */
  postBlocked: string | null;
  /** Broadcast recipients: "Reply privately" opens a direct thread with the sender. */
  canReplyPrivately: boolean;
  replyToThreadId: Id<"thread"> | null;
  retainUntil: Iso;
  /** The caller reads this thread through safeguarding oversight, not membership. */
  oversight: boolean;
  /** The caller muted push / email / SMS for this thread until `mutedUntil`. */
  muted: boolean;
  mutedUntil: Iso | null;
  /** False for the guardian copy on a staff ↔ minor thread: it always notifies. */
  canMute: boolean;
  /** Pinned / archived in the caller's own list (archived threads leave the inbox). */
  pinned: boolean;
  archived: boolean;
}

export interface MessageView {
  id: Id<"message">;
  threadId: Id<"thread">;
  sender: { userId: Id<"user">; name: string; kind: ParticipantKind };
  mine: boolean;
  body: string;
  attachments: readonly StoredFile[];
  /** Public user ids mentioned (thread members only, visible to members only). */
  mentions: readonly Id<"user">[];
  sentAt: Iso;
  /** The message this one answers; null when none, or the original is gone / hidden. */
  replyTo: ReplyQuote | null;
  reactions: readonly ReactionSummary[];
  /** `body` is the newest revision; the original is always kept for safeguarding. */
  edited: boolean;
  editedAt: Iso | null;
  /** The sender, inside the academy's edit window (`messaging.editWindowMinutes`). */
  canEdit: boolean;
  /** Oversight only: the original then each revision, oldest first. Empty otherwise. */
  revisions: readonly { body: string; at: Iso }[];
  /** Previews of the https links in the body; an image is a file read through `downloadUrl`. */
  links: readonly LinkPreview[];
  /** Only on the caller's own messages. */
  receipts: readonly Receipt[];
  receiptSummary: string | null;
  /** The caller's own message: `sent`, `delivered` (every device has it) or `read`. */
  delivery: DeliveryState | null;
  canHide: boolean;
  canReport: boolean;
  reportedByMe: boolean;
  /** How many times it was reported (oversight view only; 0 otherwise). */
  reportCount: number;
}

export interface ThreadDetail extends ThreadSummary {
  messages: readonly MessageView[];
  /** Who was copied and why — shown above the composer. */
  notice: string | null;
}

export interface MessageContact {
  userId: Id<"user">;
  name: string;
  kind: ParticipantKind;
  detail: string;
  /** The athlete(s) this contact relates to — a thread is about one of them. */
  athleteIds: readonly Id<"athlete">[];
  minor: boolean;
  /** An athlete under 18 with no guardian on record: staff can't message them (ACA-3649). */
  noGuardianOnRecord: boolean;
  /** The server's reason the caller can't start a conversation with this contact, or null. */
  blockedReason: string | null;
}

export interface BroadcastTarget {
  teamId: string;
  label: string;
  recipients: number;
}

export interface MessageInbox {
  threads: readonly ThreadSummary[];
  unread: number;
  canCompose: boolean;
  canBroadcast: boolean;
  broadcastTargets: readonly BroadcastTarget[];
  /** Staff may start a group conversation; a team conversation uses `broadcastTargets`. */
  canGroup: boolean;
  /** DSL oversight is available (restricted); `scope: "oversight"` lists every thread. */
  canOversee: boolean;
}

export interface ThreadPreview {
  ok: boolean;
  reason: string | null;
  notice: string | null;
  members: readonly ThreadMemberView[];
}

export interface MessageSearchResult {
  messageId: Id<"message">;
  threadId: Id<"thread">;
  subject: string;
  senderName: string;
  snippet: string;
  sentAt: Iso;
}

export interface MessageSearchResponse {
  items: readonly MessageSearchResult[];
  nextCursor: string | null;
}

/**
 * The console notice "N replies arrived while messaging was off" (ACA-2889 follow-up): replies a
 * family sent while the academy had messaging off were held and, once it was on again, replayed
 * into their conversations. Staff only; counted over the caller's own conversations, replayed in
 * the last 7 days. Ids, counts and times only.
 */
export interface HeldRepliesNotice {
  /** How many replies arrived while messaging was off (0: no notice). */
  count: number;
  /** The conversations they were replayed into, newest first (at most 20). */
  threads: readonly { threadId: Id<"thread">; subject: string; count: number; replayedAt: Iso }[];
  /** The newest replay: the notice's identity, so a dismissal lasts until the next reopening. */
  replayedAt: Iso | null;
}

export interface MessagingApi {
  messageInbox(query?: {
    folder?: "all" | "unread" | "pinned" | "archived";
    /** DSL only: every thread in the academy (reads are logged). */
    scope?: "mine" | "oversight";
    q?: string;
  }): Promise<MessageInbox>;
  /** Opening a thread marks it read for the caller. */
  messageThread(threadId: Id<"thread">): Promise<ThreadDetail>;
  messageContacts(query?: { q?: string }): Promise<readonly MessageContact[]>;
  /** Composer: who will be in the thread (the guardian copy) before sending. */
  previewThread(input: {
    userIds: readonly Id<"user">[];
    /** Plan a group conversation instead of a direct thread. */
    group?: boolean;
  }): Promise<ThreadPreview>;
  startThread(
    input: Idempotent & {
      subject: string;
      userIds: readonly Id<"user">[];
      /** The child the thread is about (defaults to the one the contacts share). */
      athleteId?: Id<"athlete"> | null;
      body: string;
      attachments?: readonly FileDraft[];
      /** Public user ids to mention (thread members only, max 20). */
      mentions?: readonly Id<"user">[];
    },
  ): Promise<ThreadDetail>;
  sendBroadcast(
    input: Idempotent & {
      subject: string;
      teamId: string;
      body: string;
      attachments?: readonly FileDraft[];
      /**
       * The academy's channel naming-rule prefix staff kept (ACA-1841), in front of the subject,
       * never twice. Omit to keep the subject exactly as typed.
       */
      namePrefix?: string | null;
    },
  ): Promise<ThreadDetail>;
  /**
   * A conversation where every member sees every reply: a team (`teamId`: its guardians and
   * adult athletes) or chosen people (`userIds`, two or more; staff only). Exactly one of them.
   */
  startGroup(
    input: Idempotent & {
      subject: string;
      teamId?: string | null;
      userIds?: readonly Id<"user">[];
      athleteId?: Id<"athlete"> | null;
      body: string;
      attachments?: readonly FileDraft[];
      mentions?: readonly Id<"user">[];
      /**
       * The naming-rule prefix staff kept (ACA-1841): a channel prefix with `teamId`, a chat-group
       * prefix with `userIds`. In front of the subject, never twice; omit to keep it as typed.
       */
      namePrefix?: string | null;
    },
  ): Promise<ThreadDetail>;
  sendMessage(
    input: Idempotent & {
      threadId: Id<"thread">;
      body: string;
      attachments?: readonly FileDraft[];
      /** Public user ids to mention (thread members only, max 20). */
      mentions?: readonly Id<"user">[];
      /** The message in this thread being answered. */
      replyToMessageId?: Id<"message"> | null;
    },
  ): Promise<MessageView>;
  /** Add (`on: true`) or remove the caller's reaction (one emoji); a repeat is a no-op. */
  reactToMessage(
    input: Idempotent & { messageId: Id<"message">; emoji: string; on: boolean },
  ): Promise<{ reactions: readonly ReactionSummary[] }>;
  /**
   * `GET /messages/quick-reactions` (ACA-1839): the academy's three quick reactions under a
   * message, the list to pick from and whether the caller may change them (`canManage`, the
   * server's answer). `failed_precondition` (`comms_quick_reactions_off`) while
   * `comms.quickReactions` is off: show the standard set then.
   */
  messagingQuickReactions(): Promise<QuickReactionsView>;
  /**
   * `PUT /messages/quick-reactions` (ACA-1839): staff with `settings.tenant.edit` at the academy
   * set exactly three different reactions from `choices` (`comms_quick_reactions_invalid`
   * otherwise). Audited with the emoji only; refused while the flag is off.
   */
  updateMessagingQuickReactions(
    input: Idempotent & { reactions: readonly string[] },
  ): Promise<QuickReactionsView>;
  /**
   * `GET /messages/crest-reaction` (ACA-1840): the academy's crest as a reaction under a message —
   * the token to send as `reactToMessage`'s emoji (`:crest:`), whether the academy has a crest and
   * its image (a signed 5-minute address; read again after `expiresAt`). `failed_precondition`
   * (`comms_crest_reaction_off`) while `comms.crestReaction` is off.
   */
  messagingCrestReaction(): Promise<CrestReactionView>;
  /** The sender rewrites their message inside the edit window; the original is kept. */
  editMessage(input: Idempotent & { messageId: Id<"message">; body: string }): Promise<MessageView>;
  /** Pin / unpin a thread in the caller's own list. */
  pinThread(input: Idempotent & { threadId: Id<"thread">; on: boolean }): Promise<{ on: boolean }>;
  /** Archive / unarchive a thread in the caller's own list. */
  archiveThread(
    input: Idempotent & { threadId: Id<"thread">; on: boolean },
  ): Promise<{ on: boolean }>;
  /** A broadcast recipient answers the sender only (a new direct thread, guardian rules apply). */
  replyPrivately(
    input: Idempotent & { threadId: Id<"thread">; body: string },
  ): Promise<ThreadDetail>;
  markThreadRead(input: { threadId: Id<"thread"> }): Promise<{ unread: number }>;
  /**
   * This device received new messages (a stream frame or a push) without opening them: one
   * thread, or every thread with something new. Never a read; a repeat is a no-op.
   */
  markDelivered(input?: { threadId?: Id<"thread"> | null }): Promise<{ threads: number }>;
  /** Silence push / email / SMS for one thread (8 h / 1 week / forever); `off` unmutes. */
  muteThread(
    input: Idempotent & { threadId: Id<"thread">; until: MuteChoice },
  ): Promise<{ muted: boolean; mutedUntil: Iso | null }>;
  /** Guardians / athletes only: removes it from their own view. Staff can't delete. */
  hideMessage(input: Idempotent & { messageId: Id<"message"> }): Promise<{ hidden: true }>;
  /** Raises a safeguarding concern quoting the message; the reporter gets a receipt only. */
  reportMessage(
    input: Idempotent & {
      messageId: Id<"message">;
      note: string;
      athleteId?: Id<"athlete">;
    },
  ): Promise<{ concernRef: string; message: string }>;
  /** Full-text search across messages in threads the caller belongs to. */
  searchMessages(query: {
    /** Search query (2–80 chars). */
    q: string;
    /** Max results (default 20, max 50). */
    limit?: number;
    /** Opaque cursor from a previous page. */
    cursor?: string;
  }): Promise<MessageSearchResponse>;
  /**
   * Staff: the replies that arrived while messaging was off and were replayed since it is on
   * again (ACA-2889 follow-up). A family member is refused.
   */
  heldRepliesNotice(): Promise<HeldRepliesNotice>;
}
