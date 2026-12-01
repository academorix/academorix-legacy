/**
 * Messaging (M10): threads between staff and guardians / adult athletes, under the
 * safeguarding rules in `safety/messaging.ts`:
 *
 * - no private 1:1 channel between staff and a minor — a guardian of every minor is
 *   copied automatically (`checkMessageThread`), and a minor with no guardian on record
 *   can't be messaged by staff at all;
 * - families message staff, never each other (no family ↔ family direct threads);
 * - staff can't delete; a guardian or athlete may hide a message from their own view only;
 * - retention: 7 years for a thread involving a minor, 2 for adults (`retainUntil`);
 * - team / group broadcasts go to guardians of minors and to adult athletes — never to a
 *   minor directly; replies to a broadcast open a private thread with the sender (with the
 *   same guardian copy), so a broadcast never turns into a reply-all;
 * - a group or team conversation (2.70) is started by staff, always holds staff, and every
 *   member sees every reply; a team conversation takes the broadcast audience (guardians of
 *   minors and adult athletes, never a minor), a group takes chosen contacts under the same
 *   guardian copy as a direct thread; families still can't open a channel among themselves;
 * - delivery and read receipts per participant; attachments are file slots (`StoredFile`),
 *   a voice note is one of them;
 * - notifications are ordinary `messages` intents, so quiet hours and digest apply;
 * - any participant can report a message — it becomes a safeguarding concern.
 */
import type { Id, Iso } from "../ids";
import { notificationIntent, type NotificationIntent } from "../comms/notifications";
import {
  canDeleteMessage,
  checkMessageThread,
  retainUntil,
  type ParticipantKind,
  type ThreadParticipant,
} from "../safety/messaging";
import {
  isVoiceNote,
  validateAttachments,
  type FileDraft,
  type StoredFile,
} from "../documents/files";

/**
 * `direct`: chosen people, private. `broadcast`: one-way announcement, replies go privately.
 * `group`: chosen people, everyone sees every reply. `team`: a team's families and adult
 * athletes with the staff who started it, everyone sees every reply.
 */
export type ThreadKind = "direct" | "broadcast" | "group" | "team";

/** A conversation where every member sees every reply. */
export const isGroupKind = (kind: string): boolean => kind === "group" || kind === "team";

/** Most people a group conversation holds, the guardian copies included. */
export const MAX_GROUP_MEMBERS = 50;
/** Most people a team conversation holds (a large squad's families). */
export const MAX_TEAM_MEMBERS = 250;

export type BroadcastAudience =
  | { kind: "team"; teamId: string; label: string }
  | { kind: "group"; label: string };

export interface ThreadMember {
  userId: Id<"user">;
  kind: ParticipantKind;
  name: string;
  /** `system` = copied automatically because a minor is in the thread. */
  addedBy: "creator" | "system";
  /** A minor athlete in the thread (age < 18) — drives the guardian copy and retention. */
  minor: boolean;
}

export interface MessageThread {
  id: Id<"thread">;
  kind: ThreadKind;
  subject: string;
  members: readonly ThreadMember[];
  /** The athletes the thread is about — a report becomes a concern about one of them. */
  athleteIds: readonly Id<"athlete">[];
  audience: BroadcastAudience | null;
  /** Broadcasts: false — recipients reply privately to the sender. */
  repliesAllowed: boolean;
  /** For a private reply to a broadcast: the broadcast it came from. */
  replyToThreadId: Id<"thread"> | null;
  involvesMinor: boolean;
  createdBy: Id<"user">;
  createdAt: Iso;
  lastMessageAt: Iso;
  retainUntil: Iso;
}

export interface MessageReport {
  userId: Id<"user">;
  at: Iso;
  /** The safeguarding concern it raised (a receipt ref — the raiser can't read the case). */
  concernRef: string;
}

export interface Message {
  id: Id<"message">;
  threadId: Id<"thread">;
  senderUserId: Id<"user">;
  senderKind: ParticipantKind;
  body: string;
  attachments: readonly StoredFile[];
  sentAt: Iso;
  /** Users who hid it from their own view (guardians / athletes only). */
  hiddenFor: readonly Id<"user">[];
  reports: readonly MessageReport[];
  retainUntil: Iso;
}

/** Per member: the last time they read the thread. */
export type ReadMarks = Readonly<Record<string, Iso>>;

export const MAX_MESSAGE_LENGTH = 4000;

export function validateMessage(
  body: string,
  attachments: readonly FileDraft[] = [],
): string | null {
  const text = body.trim();
  if (!text && attachments.length === 0) return "Write a message or attach a file";
  if (text.length > MAX_MESSAGE_LENGTH)
    return `Keep messages under ${MAX_MESSAGE_LENGTH.toLocaleString("en")} characters`;
  return validateAttachments(attachments, { voice: true });
}

export function validateSubject(subject: string): string | null {
  const s = subject.trim();
  if (s.length < 2) return "Add a subject";
  if (s.length > 120) return "Keep the subject under 120 characters";
  return null;
}

export interface ThreadCandidate extends ThreadParticipant {
  name: string;
}

export interface ThreadPlan {
  ok: boolean;
  reason: string | null;
  members: ThreadMember[];
  /** Plain-language note about who was copied, for the composer. */
  notice: string | null;
  involvesMinor: boolean;
}

/**
 * Plans a direct thread started by `creator` with `others`. Families may only start
 * threads with staff; staff + minor ⇒ a guardian is copied (the first in contact order);
 * a minor with no guardian ⇒ refused.
 */
export function planDirectThread(
  creator: ThreadCandidate,
  others: readonly ThreadCandidate[],
  guardianNames: Readonly<Record<string, string>> = {},
): ThreadPlan {
  const all = [creator, ...others.filter((o) => o.userId !== creator.userId)];
  const deny = (reason: string): ThreadPlan => ({
    ok: false,
    reason,
    members: [],
    notice: null,
    involvesMinor: false,
  });
  if (all.length < 2) return deny("Choose who to message");
  const hasStaff = all.some((p) => p.kind === "staff");
  if (!hasStaff) return deny("Families message the academy's staff, not each other");
  const check = checkMessageThread(all);
  if (!check.ok) return deny(check.reason ?? "This thread isn't allowed");
  const isMinor = (p: ThreadParticipant) => p.kind === "athlete" && (p.age ?? 0) < 18;
  const members: ThreadMember[] = all.map((p) => ({
    userId: p.userId as Id<"user">,
    kind: p.kind,
    name: p.name,
    addedBy: "creator",
    minor: isMinor(p),
  }));
  for (const g of check.addGuardians)
    members.push({
      userId: g as Id<"user">,
      kind: "guardian",
      name: guardianNames[g] ?? "Guardian",
      addedBy: "system",
      minor: false,
    });
  const involvesMinor = members.some((m) => m.minor);
  const copied = members.filter((m) => m.addedBy === "system").map((m) => m.name);
  return {
    ok: true,
    reason: null,
    members,
    notice: copied.length
      ? `${copied.join(" and ")} ${copied.length === 1 ? "is" : "are"} copied — a guardian is always included when staff message an athlete under 18`
      : null,
    involvesMinor,
  };
}

/**
 * Plans a group conversation: the same rules as a direct thread (staff present, the guardian
 * copy for every minor), plus: only staff start one, it names at least two other people, and
 * it stays under `MAX_GROUP_MEMBERS`. Every member sees every reply.
 */
export function planGroupThread(
  creator: ThreadCandidate,
  others: readonly ThreadCandidate[],
  guardianNames: Readonly<Record<string, string>> = {},
): ThreadPlan {
  const deny = (reason: string): ThreadPlan => ({
    ok: false,
    reason,
    members: [],
    notice: null,
    involvesMinor: false,
  });
  if (creator.kind !== "staff") return deny("Only staff can start a group conversation");
  const chosen = others.filter((o) => o.userId !== creator.userId);
  if (new Set(chosen.map((o) => o.userId)).size < 2)
    return deny("Choose at least two people for a group conversation");
  const p = planDirectThread(creator, chosen, guardianNames);
  if (!p.ok) return p;
  if (p.members.length > MAX_GROUP_MEMBERS)
    return deny(`A group conversation holds up to ${MAX_GROUP_MEMBERS} people`);
  const everyone = "Everyone in this conversation sees every reply";
  return { ...p, notice: p.notice ? `${p.notice}. ${everyone}.` : `${everyone}.` };
}

/**
 * Broadcast recipients for a roster: each minor's guardians (deduplicated), and adult
 * athletes themselves. A minor is never a direct recipient of a broadcast.
 */
export function broadcastRecipients(
  roster: readonly {
    athleteUserId: string | null;
    age: number;
    guardianUserIds: readonly string[];
  }[],
): { userId: string; kind: ParticipantKind }[] {
  const out = new Map<string, ParticipantKind>();
  for (const r of roster) {
    if (r.age >= 18 && r.athleteUserId) out.set(r.athleteUserId, "athlete");
    else for (const g of r.guardianUserIds) if (!out.has(g)) out.set(g, "guardian");
  }
  return [...out].map(([userId, kind]) => ({ userId, kind }));
}

/**
 * ACA-2775: an athlete member of a thread turned 18 and took over. Their member row is no longer a
 * minor's, and the guardian copy that was there only for them ends: a guardian the system added
 * (never one who was a party in their own right) and who is now a former guardian leaves, unless
 * another member of the thread is still a minor (a sibling keeps the copy). Messages stay (they are
 * evidence) and so does the thread's minor retention.
 */
export function handoverMemberChanges(
  members: readonly { userId: string; kind: string; addedBy: string; minor: boolean }[],
  athleteUserId: string,
  formerGuardianUserIds: readonly string[],
): { adultAthlete: boolean; dropGuardians: string[] } {
  const me = members.find((m) => m.kind === "athlete" && m.userId === athleteUserId);
  if (!me) return { adultAthlete: false, dropGuardians: [] };
  const otherMinor = members.some(
    (m) => m.kind === "athlete" && m.minor && m.userId !== athleteUserId,
  );
  const former = new Set(formerGuardianUserIds);
  const dropGuardians = otherMinor
    ? []
    : members
        .filter((m) => m.kind === "guardian" && m.addedBy === "system" && former.has(m.userId))
        .map((m) => m.userId);
  return { adultAthlete: me.minor, dropGuardians };
}

export function isMember(t: Pick<MessageThread, "members">, userId: string): boolean {
  return t.members.some((m) => m.userId === userId);
}

/** Why `userId` can't post in the thread now, or null. */
export function checkCanPost(
  t: Pick<MessageThread, "members" | "kind" | "repliesAllowed" | "createdBy">,
  userId: string,
): string | null {
  const m = t.members.find((x) => x.userId === userId);
  if (!m) return "You're not in this conversation";
  if (t.kind === "broadcast" && !t.repliesAllowed && t.createdBy !== userId)
    return "Replies to an announcement go privately to the sender";
  // A group or team conversation is never left without staff (families don't message each
  // other): if every staff member is gone, nobody posts.
  if (isGroupKind(t.kind) && !t.members.some((x) => x.kind === "staff"))
    return "This conversation has no staff member any more";
  return null;
}

/** Hide = remove from the actor's own view. Staff can't (messages are evidence). */
export function checkCanHide(actorKind: ParticipantKind): string | null {
  return canDeleteMessage(actorKind)
    ? null
    : "Staff can't delete messages — they're kept for safeguarding";
}

export function messageRetainUntil(sentAt: Iso, involvesMinor: boolean): Iso {
  return retainUntil(sentAt, involvesMinor);
}

/** Messages past retention drop out of every view (the backend purges them). */
export function isRetained(m: Pick<Message, "retainUntil">, now: Date): boolean {
  return new Date(m.retainUntil).getTime() > now.getTime();
}

export function visibleTo(m: Pick<Message, "hiddenFor">, userId: string): boolean {
  return !m.hiddenFor.includes(userId as Id<"user">);
}

/** Unread = messages from others after the member's read mark. */
export function unreadIn(
  messages: readonly Pick<Message, "senderUserId" | "sentAt" | "hiddenFor">[],
  userId: string,
  lastReadAt: Iso | undefined,
): number {
  return messages.filter(
    (m) =>
      m.senderUserId !== userId &&
      visibleTo(m, userId) &&
      (lastReadAt === undefined || m.sentAt > lastReadAt),
  ).length;
}

export interface Receipt {
  userId: string;
  name: string;
  /** When a device of theirs received it (a stream frame, a push, or an inbox fetch). */
  deliveredAt: Iso | null;
  readAt: Iso | null;
}

/** Per member: the last time one of their devices received the thread's messages. */
export type DeliveryMarks = Readonly<Record<string, Iso>>;

/**
 * For one message: who among the other members received it (delivery mark ≥ sentAt) and read
 * it (read mark ≥ sentAt). Reading implies delivery.
 */
export function readReceipts(
  t: Pick<MessageThread, "members">,
  m: Pick<Message, "senderUserId" | "sentAt">,
  marks: ReadMarks,
  delivered: DeliveryMarks = {},
): Receipt[] {
  return t.members
    .filter((x) => x.userId !== m.senderUserId)
    .map((x) => {
      const at = marks[x.userId];
      const readAt = at && at >= m.sentAt ? at : null;
      const got = delivered[x.userId];
      return {
        userId: x.userId,
        name: x.name,
        deliveredAt: got && got >= m.sentAt ? got : readAt,
        readAt,
      };
    });
}

/** Where one of the caller's own messages stands. */
export type DeliveryState = "sent" | "delivered" | "read";

/**
 * `read` once every other member read it, `delivered` once every other member's device has it,
 * `sent` until then (and for a thread with nobody else in it).
 */
export function deliveryState(receipts: readonly Receipt[]): DeliveryState {
  if (receipts.length === 0) return "sent";
  if (receipts.every((r) => r.readAt)) return "read";
  if (receipts.every((r) => r.deliveredAt)) return "delivered";
  return "sent";
}

/** "Read by 2 of 3", "Read", "Delivered", "Delivered to 1 of 3", "Sent". */
export function receiptSummary(receipts: readonly Receipt[]): string {
  const read = receipts.filter((r) => r.readAt).length;
  const delivered = receipts.filter((r) => r.deliveredAt).length;
  if (receipts.length === 0) return "Sent";
  if (read === receipts.length) return receipts.length === 1 ? "Read" : "Read by everyone";
  if (read > 0) return `Read by ${read} of ${receipts.length}`;
  if (delivered === receipts.length) return "Delivered";
  if (delivered > 0) return `Delivered to ${delivered} of ${receipts.length}`;
  return "Sent";
}

/**
 * The short text a push / email / SMS carries for a message. Never an attachment name; at most
 * 90 characters of the body; a voice note says so; with previews off (the academy's
 * `messaging.pushPreviews`) it says only that there is a message.
 */
export function notificationPreview(
  message: Pick<Message, "body"> & { attachments: readonly { mime: string }[] },
  showPreview = true,
): string {
  if (!showPreview) return "New message";
  const text = message.body.trim();
  if (text) return text.length > 90 ? `${text.slice(0, 89)}…` : text;
  const n = message.attachments.length;
  if (n > 0 && message.attachments.every(isVoiceNote))
    return n === 1 ? "Sent a voice message" : `Sent ${n} voice messages`;
  return `Sent ${n === 1 ? "an attachment" : `${n} attachments`}`;
}

/**
 * One `messages.message` intent per member except the sender (and except mentioned members).
 * Bodies are a short preview only — never an attachment name — and quiet hours / digest apply (not mandatory).
 * Mentioned members receive a `messages.mention` intent instead (via mentionIntents).
 */
export function messageIntents(input: {
  thread: Pick<MessageThread, "id" | "subject" | "members" | "athleteIds">;
  message: Pick<Message, "id" | "senderUserId" | "body" | "attachments" | "sentAt">;
  senderName: string;
  /** User ids to skip (they get mention intents instead). */
  mentionedUserIds?: readonly string[];
  /** False: no body preview and no subject in the notification (`messaging.pushPreviews`). */
  showPreview?: boolean;
}): NotificationIntent[] {
  const showPreview = input.showPreview ?? true;
  const preview = notificationPreview(input.message, showPreview);
  const mentioned = new Set(input.mentionedUserIds ?? []);
  return input.thread.members
    .filter((m) => m.userId !== input.message.senderUserId && !mentioned.has(m.userId))
    .map((m) =>
      notificationIntent("messages", "message", {
        dedupeKey: `message:${input.message.id}:${m.userId}`,
        recipientUserId: m.userId,
        athleteId: input.thread.athleteIds.length === 1 ? input.thread.athleteIds[0]! : null,
        // The subject may name a child, so it goes only where previews are allowed.
        title: showPreview ? `${input.senderName} · ${input.thread.subject}` : input.senderName,
        body: preview,
        createdAt: input.message.sentAt,
        data: { threadId: input.thread.id, fromName: input.senderName },
      }),
    );
}

/**
 * One `messages.mention` intent per mentioned member (not the sender, must be a thread member).
 * Title does NOT include the thread subject (may name a child). Preview follows the same 90-char rule.
 */
export function mentionIntents(input: {
  thread: Pick<MessageThread, "id" | "members">;
  message: Pick<Message, "id" | "senderUserId" | "body" | "attachments" | "sentAt">;
  senderName: string;
  /** Public user ids mentioned in the message (validated as thread members by the caller). */
  mentionedUserIds: readonly string[];
  /** False: no body preview in the notification (`messaging.pushPreviews`). */
  showPreview?: boolean;
}): NotificationIntent[] {
  const preview = notificationPreview(input.message, input.showPreview ?? true);
  const memberIds = new Set(input.thread.members.map((m) => m.userId));
  return input.mentionedUserIds
    .filter(
      (userId) => userId !== input.message.senderUserId && memberIds.has(userId as Id<"user">),
    )
    .map((userId) =>
      notificationIntent("messages", "mention", {
        dedupeKey: `mention:${input.message.id}:${userId}`,
        recipientUserId: userId,
        athleteId: null,
        title: `${input.senderName} mentioned you`,
        body: preview,
        createdAt: input.message.sentAt,
        data: { threadId: input.thread.id, fromName: input.senderName },
      }),
    );
}

/** The concern text raised when someone reports a message (quotes it for the DSL). */
export function reportConcernSummary(input: {
  reporterNote: string;
  senderName: string;
  sentAt: Iso;
  body: string;
}): string {
  const quote = input.body.trim() || "(attachment only)";
  const note = input.reporterNote.trim();
  return `${note ? `${note}\n\n` : ""}Reported message from ${input.senderName} at ${input.sentAt.slice(0, 16).replace("T", " ")}:\n"${quote.length > 500 ? `${quote.slice(0, 499)}…` : quote}"`;
}

export function validateReport(note: string): string | null {
  if (note.trim().length > 1000) return "Keep the note under 1,000 characters";
  return null;
}
