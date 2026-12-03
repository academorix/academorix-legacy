/**
 * messaging's endpoints (M10, spec 054): threads (direct, group, team) and broadcasts, messages,
 * replies, edits, reactions, reports, read and delivery marks, link previews, search, and the
 * internal jobs that keep the store (the daily retention purge, which also removes held inbound
 * replies past their retention, ACA-2889). Every exposed handler starts at the module gate
 * (`gatedCaller`, gate.ts); tenant and user come from AuthData only.
 */
import { randomUUID } from "node:crypto";

import {
  broadcastRecipients,
  checkCanEdit,
  checkCanHide,
  checkCanMute,
  checkCanPost,
  deliveryState,
  extractLinks,
  guardianCopyBlock,
  hasNoGuardianOnRecord,
  inThreadFolder,
  isCrestReaction,
  isGroupKind,
  isMuted,
  isVoiceNote,
  MAX_REACTIONS_PER_MEMBER,
  MAX_TEAM_MEMBERS,
  mentionIntents,
  MUTE_CHOICES,
  messageIntents,
  messageRetainUntil,
  muteUntil,
  planDirectThread,
  planGroupThread,
  readReceipts,
  receiptSummary,
  replyQuote,
  reportConcernSummary,
  summarizeReactions,
  unmutedIntents,
  unreadIn,
  validateMessage,
  validateReaction,
  validateReport,
  validateSubject,
  type DeliveryState,
  type LinkPreview,
  type MuteChoice,
  type NotificationIntent,
  type ParticipantKind,
  type ReactionSummary,
  type ReplyQuote,
  type ThreadCandidate,
  type ThreadMember,
  type ThreadParticipant,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { files, iam, identity, notifications, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { academyRootOf, can } from "#lib/authz";
import { type MemberAvatar, memberAvatarMap } from "#lib/member-avatars";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import { allowedOn } from "#lib/relations";
import { authAs } from "#lib/synthetic-auth";
import { recordAudit, recordSystemAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { requireMessagingCrestAdd } from "../functions/crest-reaction";
import { messagingUnfurl } from "../../../infra/topics";
import { afterMessagingRetention } from "../functions/cron-heartbeats";
import { announceThreadEvent } from "../listeners/fanout.listener";
import { unarchiveForNewMessage } from "../functions/unarchive.function";
import { gatedCaller } from "../functions/gate.function";
import { subjectOnCreate } from "../functions/naming";
import {
  EditRow,
  HiddenRow,
  LinkRow,
  MemberRow,
  MessageRow,
  ReactionRow,
  ReportRow,
  ThreadRow,
  type AttachmentJson,
  type Member,
  type Message,
  type Thread,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  asAcademy,
  lapsedAthleteMembers,
  lapsedLogins,
  myMember,
  myMembers,
  reachedMembers,
} from "../functions/own-member.function";
import { reportNotices } from "../functions/report-notices.function";
import { sendIntents } from "#lib/notify-intents";
import { editWindowMinutes, linkPreviews, pushPreviews } from "../listeners/settings-read.listener";
import { callerName } from "../functions/caller-name";

/*
 * Messaging (M10), ported from the fixture adapter onto Postgres. Contacts and relationships
 * come from safety's care read model (`careContext`, `relations`); attachments are files
 * already uploaded to the files service (their ids); reports go through safety's own
 * `raiseConcern` (its rules, DSL routing, audit). Message bodies never enter the audit chain.
 */

type Em = EntityManager;
type Caller = AuthData & { tenantID: string };
type Ctx = Awaited<ReturnType<typeof safety.careContext>>;
type CareAthlete = Ctx["athletes"][number];

// --- wire ------------------------------------------------------------------------------------------

export interface MemberWire {
  userId: string;
  name: string;
  kind: string;
  copied: boolean;
  detail: string;
  /** The member's character avatar (preset ids); absent / null = their default. */
  avatar?: MemberAvatar | null;
}

/** Fills in the members' avatars with one identity call for the whole response. */
async function withAvatars<T extends { members: MemberWire[] }>(threads: T[]): Promise<T[]> {
  const avatars = await memberAvatarMap(
    threads.flatMap((t) => t.members.map((m) => m.userId)),
    (req) => identity.memberAvatars(req),
  );
  for (const t of threads) for (const m of t.members) m.avatar = avatars.get(m.userId) ?? null;
  return threads;
}

export interface ThreadSummaryWire {
  id: string;
  kind: string;
  subject: string;
  audience: { kind: string; teamId?: string; label: string } | null;
  members: MemberWire[];
  athletes: { id: string; name: string }[];
  lastMessage: { preview: string; senderName: string; sentAt: string } | null;
  unread: number;
  involvesMinor: boolean;
  postBlocked: string | null;
  canReplyPrivately: boolean;
  replyToThreadId: string | null;
  retainUntil: string;
  oversight: boolean;
  /** The caller muted this thread's push / email / SMS until `mutedUntil`. */
  muted: boolean;
  mutedUntil: string | null;
  /** False for the guardian copy on a staff ↔ minor thread (and for oversight readers). */
  canMute: boolean;
  /** The caller's own view only (2.70). */
  pinned: boolean;
  archived: boolean;
}

export interface MessageWire {
  id: string;
  threadId: string;
  sender: { userId: string; name: string; kind: string };
  mine: boolean;
  body: string;
  attachments: AttachmentJson[];
  mentions: string[];
  sentAt: string;
  /** The message this one answers; null when none, or the original is gone / hidden for me. */
  replyTo: ReplyQuote | null;
  reactions: ReactionSummary[];
  /** `body` is the newest revision; the original and every revision are kept. */
  edited: boolean;
  editedAt: string | null;
  canEdit: boolean;
  /** Oversight only: the original then each revision, oldest first. Empty otherwise. */
  revisions: { body: string; at: string }[];
  /** Previews of the https links in the body (2.70); images are files in the private bucket. */
  links: LinkPreview[];
  receipts: { userId: string; name: string; deliveredAt: string | null; readAt: string | null }[];
  receiptSummary: string | null;
  /** The caller's own message only: `sent`, `delivered` (every device has it) or `read`. */
  delivery: DeliveryState | null;
  canHide: boolean;
  canReport: boolean;
  reportedByMe: boolean;
  reportCount: number;
}

export interface ThreadDetailWire extends ThreadSummaryWire {
  messages: MessageWire[];
  notice: string | null;
}

export interface ContactWire {
  userId: string;
  name: string;
  kind: string;
  detail: string;
  athleteIds: string[];
  minor: boolean;
  /** An athlete under 18 with no guardian on record: staff can't message them (ACA-3649). */
  noGuardianOnRecord: boolean;
  /**
   * Why the caller can't start a conversation with this contact (the guardian copy can't be
   * made), or null. The server's own words; starting the thread refuses the same way.
   */
  blockedReason: string | null;
}

export interface InboxWire {
  threads: ThreadSummaryWire[];
  unread: number;
  canCompose: boolean;
  canBroadcast: boolean;
  broadcastTargets: { teamId: string; label: string; recipients: number }[];
  /** Staff may start a group conversation (2.70); a team conversation uses `broadcastTargets`. */
  canGroup: boolean;
  canOversee: boolean;
}

// --- the viewer ------------------------------------------------------------------------------------

/** Who is asking, as messaging sees them (also read by held-replies.ts). */
export interface Viewer {
  a: Caller;
  childIds: string[];
  selfAthleteId: string | null;
  coachedTeamIds: string[];
  isStaff: boolean;
  canSend: boolean;
  canReply: boolean;
  canOversee: boolean;
}

/** The caller's relations and what they may do in messaging. */
export async function viewer(a: Caller): Promise<Viewer> {
  const rel = await safety.relations();
  const canSend = can(a, "messages.send", null) || rel.coachedTeamIds.length > 0;
  return {
    a,
    childIds: rel.childIds,
    selfAthleteId: rel.selfAthleteId,
    coachedTeamIds: rel.coachedTeamIds,
    isStaff: canSend,
    canSend,
    canReply: rel.childIds.length > 0 || !!rel.selfAthleteId,
    // Oversight is the academy's safeguarding lead's: on the academy root, never from a branch
    // grant (ACA-2649).
    canOversee: can(a, "messages.oversee", academyRootOf(a)),
  };
}

/**
 * Whether the caller may message an athlete's family (ACA-2649): `messages.send` on the athlete's
 * own node or one of their teams', or as the coach of one of their teams. A grant on one branch
 * never reaches another branch's families.
 */
export function sendsAbout(v: Pick<Viewer, "a" | "coachedTeamIds">, x: CareAthlete): boolean {
  if (can(v.a, "messages.send", x.scopePath)) return true;
  return x.teams.some(
    (t) => v.coachedTeamIds.includes(t.teamId) || can(v.a, "messages.send", t.teamPath),
  );
}

const fullName = (x: CareAthlete) => `${x.firstName} ${x.lastName}`;

async function contextFor(v: Viewer): Promise<Ctx> {
  if (can(v.a, "messages.send", null))
    return safety.careContext({ allAthletes: true, allStaff: true });
  // The caller's own athlete record comes too (a junior coach under 18): their age and guardians
  // decide the guardian copy, and a missing record would count them as an adult (ACA-3649).
  if (v.coachedTeamIds.length && !v.childIds.length)
    return safety.careContext({
      teamIds: v.coachedTeamIds,
      allStaff: true,
      ...(v.selfAthleteId ? { athleteIds: [v.selfAthleteId] } : {}),
    });
  const own = [...v.childIds, ...(v.selfAthleteId ? [v.selfAthleteId] : [])];
  return safety.careContext({ athleteIds: own, teamIds: v.coachedTeamIds, allStaff: true });
}

/**
 * The caller as a thread participant, for the guardian-copy rule. Their own athlete record decides
 * their age; when it can't be read they count as a minor with no guardian on record, so a missing
 * record refuses instead of opening a private channel with staff (ACA-3649, fail closed).
 */
function selfParticipant(v: Viewer, ctx: Ctx, kind: ParticipantKind): ThreadParticipant {
  if (!v.selfAthleteId) return { userId: v.a.userID, kind };
  const x = ctx.athletes.find((y) => y.id === v.selfAthleteId);
  return {
    userId: v.a.userID,
    kind: "athlete",
    age: x?.age ?? 0,
    guardianUserIds: x?.guardianUserIds ?? [],
  };
}

function contactsFor(v: Viewer, ctx: Ctx): ContactWire[] {
  const out = new Map<string, ContactWire>();
  const people = new Map(ctx.people.map((p) => [p.userId, p]));
  const add = (c: ContactWire) => {
    if (c.userId === v.a.userID) return;
    const prev = out.get(c.userId);
    out.set(
      c.userId,
      prev ? { ...prev, athleteIds: [...new Set([...prev.athleteIds, ...c.athleteIds])] } : c,
    );
  };
  const familyOf = (x: CareAthlete) => {
    for (const g of x.guardianUserIds)
      add({
        userId: g,
        name: people.get(g)?.name ?? "Guardian",
        kind: "guardian",
        detail: `${x.firstName}'s guardian`,
        athleteIds: [x.id],
        minor: false,
        noGuardianOnRecord: false,
        blockedReason: null,
      });
    if (x.athleteUserId) {
      const orphan = hasNoGuardianOnRecord({
        userId: x.athleteUserId,
        kind: "athlete",
        age: x.age,
        guardianUserIds: x.guardianUserIds,
      });
      add({
        userId: x.athleteUserId,
        name: fullName(x),
        kind: "athlete",
        detail:
          x.age >= 18
            ? `Athlete, ${x.age}`
            : orphan
              ? `Athlete, ${x.age} — no guardian on record`
              : `Athlete, ${x.age} — a guardian is copied`,
        athleteIds: [x.id],
        minor: x.age < 18,
        noGuardianOnRecord: orphan,
        blockedReason: null,
      });
    }
  };
  const coached = new Set(v.coachedTeamIds);
  if (v.canSend)
    for (const x of ctx.athletes)
      if (sendsAbout(v, x) || x.teams.some((t) => coached.has(t.teamId))) familyOf(x);
  // Staff ↔ staff (Staff → Message / Request documents, S.7): colleagues, about no child.
  if (v.isStaff)
    for (const p of ctx.people)
      if (p.kind === "staff")
        add({
          userId: p.userId,
          name: p.name,
          kind: "staff",
          detail: "Staff",
          athleteIds: [],
          minor: false,
          noGuardianOnRecord: false,
          blockedReason: null,
        });
  const own = new Set([...v.childIds, ...(v.selfAthleteId ? [v.selfAthleteId] : [])]);
  for (const x of ctx.athletes.filter((y) => own.has(y.id))) {
    const teams = new Set(x.teams.map((t) => t.teamId));
    for (const p of ctx.people) {
      if (p.kind !== "staff") continue;
      const team = p.teamIds.find((t) => teams.has(t));
      if (team)
        add({
          userId: p.userId,
          name: p.name,
          kind: "staff",
          detail: `${p.title === "head_coach" ? "Head coach" : "Coach"} · ${x.teams.find((t) => t.teamId === team)?.teamName ?? "Team"}`,
          athleteIds: [x.id],
          minor: false,
          noGuardianOnRecord: false,
          blockedReason: null,
        });
      else if (p.office)
        add({
          userId: p.userId,
          name: p.name,
          kind: "staff",
          detail: "Academy office",
          athleteIds: [x.id],
          minor: false,
          noGuardianOnRecord: false,
          blockedReason: null,
        });
    }
  }
  // The guardian copy, the same check starting the thread makes (ACA-3649): a minor with no
  // guardian on record is offered but marked, never silently dropped or silently allowed.
  const athletes = new Map(ctx.athletes.map((x) => [x.id, x]));
  const self = selfParticipant(v, ctx, v.isStaff ? "staff" : "guardian");
  for (const c of out.values()) {
    const x = c.kind === "athlete" ? athletes.get(c.athleteIds[0]!) : undefined;
    const them: ThreadParticipant =
      c.kind === "athlete"
        ? {
            userId: c.userId,
            kind: "athlete",
            age: x?.age ?? 0,
            guardianUserIds: x?.guardianUserIds ?? [],
          }
        : { userId: c.userId, kind: c.kind as ParticipantKind };
    c.blockedReason = guardianCopyBlock(self, them);
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function plan(
  v: Viewer,
  ctx: Ctx,
  userIds: readonly string[],
  aboutId?: string | null,
  /** A group conversation (2.70): staff only, two or more people, everyone sees every reply. */
  group = false,
) {
  if (!v.canSend && !v.canReply)
    throw coded.permissionDenied(
      "messaging_your_role_cannot_send_messages",
      "Your role can't send messages",
    );
  if (userIds.length === 0)
    throw coded.invalidArgument("messaging_choose_who_to_message", "Choose who to message");
  const contacts = contactsFor(v, ctx);
  const chosen = userIds.map((id) => {
    const c = contacts.find((x) => x.userId === id);
    // Someone outside your contacts is indistinguishable from someone who doesn't exist.
    if (!c) throw coded.notFound("messaging_person_not_found", "person not found");
    return c;
  });
  const athletes = new Map(ctx.athletes.map((x) => [x.id, x]));
  const own = [...v.childIds, ...(v.selfAthleteId ? [v.selfAthleteId] : [])];
  // A family contact is reached through one of their athletes: the caller's own child (or self),
  // or an athlete the caller may message about on that athlete's own node (ACA-2649). Staff are
  // colleagues, about no child. Anyone else is not found.
  const reaches = (c: ContactWire) =>
    c.kind === "staff" ||
    c.athleteIds.some((id) => {
      const x = athletes.get(id);
      return own.includes(id) || (x !== undefined && sendsAbout(v, x));
    });
  if (!chosen.every(reaches))
    throw coded.notFound("messaging_person_not_found", "person not found");
  const shared = chosen.flatMap((c) => c.athleteIds);
  let about: string[];
  if (aboutId) {
    if (!shared.includes(aboutId) && !own.includes(aboutId))
      throw coded.invalidArgument(
        "messaging_thread_must_be_about_athlete",
        "The thread must be about an athlete you share",
      );
    about = [aboutId];
  } else if (group) {
    // A group is about every athlete its people share with the caller.
    about = [...new Set(shared)].slice(0, 50);
  } else {
    const common = shared.filter((x) => chosen.every((c) => c.athleteIds.includes(x)));
    about = [...new Set(common.length ? common.slice(0, 1) : shared.slice(0, 1))];
  }
  const names = new Map(ctx.people.map((p) => [p.userId, p.name]));
  const guardianNames = Object.fromEntries(
    [...about, ...chosen.filter((c) => c.kind === "athlete").flatMap((c) => c.athleteIds)]
      .flatMap((id) => athletes.get(id)?.guardianUserIds ?? [])
      .map((g) => [g, names.get(g) ?? "Guardian"]),
  );
  const candidate = (c: ContactWire): ThreadCandidate => {
    if (c.kind !== "athlete")
      return { userId: c.userId, kind: c.kind as ParticipantKind, name: c.name };
    const x = athletes.get(c.athleteIds[0]!)!;
    return {
      userId: c.userId,
      kind: "athlete",
      name: c.name,
      age: x.age,
      guardianUserIds: x.guardianUserIds,
    };
  };
  // The caller's own athlete record decides their age; a missing one fails closed (ACA-3649).
  const self: ThreadCandidate = {
    ...selfParticipant(
      v,
      ctx,
      v.isStaff && !(about.length > 0 && about.every((x) => v.childIds.includes(x)))
        ? "staff"
        : "guardian",
    ),
    name: await callerName(v.a),
  };
  const p = (group ? planGroupThread : planDirectThread)(
    self,
    chosen.map(candidate),
    guardianNames,
  );
  const involvesMinor = p.involvesMinor || about.some((id) => (athletes.get(id)?.age ?? 99) < 18);
  return { plan: p, about, involvesMinor, contacts };
}

// --- persistence -----------------------------------------------------------------------------------

async function rememberTenant(em: Em, tenantId: string) {
  await em.execute(
    "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
    [fromPublicId("tenant", tenantId)],
  );
}

/**
 * Row 2.20 (`comm.message_read_time`): the member opened the thread at `at`, so every message from
 * someone else that arrived after their previous read mark (and by now) was read by them just now.
 * First read wins (`ON CONFLICT DO NOTHING`); a message they sent is never a read. Ids and a
 * timestamp only.
 */
async function recordReads(
  em: Em,
  tenantId: string,
  threadId: string,
  userId: string,
  previous: Date | null,
  at: Date,
) {
  await em.execute(
    `INSERT INTO message_reads (message_id, user_id, tenant_id, read_at, retain_until)
     SELECT m.id, ?::uuid, m.tenant_id, ?::timestamptz, m.retain_until
       FROM messages m
      WHERE m.tenant_id = ?::uuid AND m.thread_id = ?::uuid
        AND m.sender_user_id <> ?::uuid AND m.sent_at <= ?::timestamptz
        AND (?::timestamptz IS NULL OR m.sent_at > ?::timestamptz)
     ON CONFLICT DO NOTHING`,
    [
      fromPublicId("user", userId),
      at,
      fromPublicId("tenant", tenantId),
      fromPublicId("thread", threadId),
      fromPublicId("user", userId),
      at,
      previous,
      previous,
    ],
  );
}

async function attachmentsFor(
  a: Caller,
  fileIds: readonly string[] | undefined,
  ownerId: string,
  readers: string[],
) {
  if (!fileIds?.length) return [];
  if (fileIds.length > 5)
    throw coded.invalidArgument("messaging_attach_up_to_5_files", "Attach up to 5 files");
  // Only message uploads: a file uploaded for another purpose (a safety record, a document) is
  // never laundered into a thread (files' `purposes` check).
  const r = await files.attachFiles({
    fileIds: [...fileIds],
    ownerId,
    readers,
    purposes: ["message"],
  });
  return r.files.map((f) => ({
    id: f.id,
    name: f.name,
    mime: f.mime,
    sizeBytes: f.sizeBytes,
    sha256: f.sha256,
    storage: f.storage,
    url: null,
    uploadedBy: f.uploadedBy,
    uploadedAt: f.uploadedAt,
    durationSeconds: f.durationSeconds ?? null,
  }));
}

/** What `validateMessage` checks of a stored attachment (a voice note keeps its length). */
const attachmentDraft = (x: AttachmentJson) => ({
  name: x.name,
  mime: x.mime,
  sizeBytes: x.sizeBytes,
  durationSeconds: x.durationSeconds ?? null,
});

/**
 * Records that one of `userId`'s devices now holds the messages of these threads (2.70) and
 * returns, per thread whose mark moved, the other members whose messages just became
 * delivered: they get the `delivered` frame. Call inside the tenant transaction.
 */
async function markDeliveredIn(
  em: Em,
  userId: string,
  mine: readonly Member[],
  threads: readonly Thread[],
): Promise<{ threadId: string; recipients: string[] }[]> {
  const at = new Date();
  const byId = new Map(threads.map((t) => [t.id as string, t]));
  const moved: { t: Thread; prev: Date | null }[] = [];
  for (const row of mine) {
    const t = byId.get(row.threadId);
    if (!t) continue;
    if (row.deliveredAt && row.deliveredAt.getTime() >= t.lastMessageAt.getTime()) continue;
    moved.push({ t, prev: row.deliveredAt ?? null });
    row.deliveredAt = at;
  }
  if (moved.length === 0) return [];
  await em.flush();
  const out: { threadId: string; recipients: string[] }[] = [];
  // Newest threads first; a first-ever inbox fetch tells the senders of the latest 50.
  const newest = [...moved].sort(
    (x, y) => y.t.lastMessageAt.getTime() - x.t.lastMessageAt.getTime(),
  );
  for (const { t, prev } of newest.slice(0, 50)) {
    const fresh = await em.find(
      MessageRow,
      {
        threadId: t.id as never,
        senderUserId: { $ne: userId as never },
        ...(prev ? { sentAt: { $gt: prev } } : {}),
      },
      { orderBy: { sentAt: "desc" }, limit: 50 },
    );
    const senders = [...new Set(fresh.map((m) => m.senderUserId as string))];
    // G-1: a stored athlete login under 13 hears nothing of the thread, not even "delivered".
    const rows = senders.length
      ? await em.find(MemberRow, { threadId: t.id as never, userId: { $in: senders as never[] } })
      : [];
    const gone = await lapsedAthleteMembers(rows);
    const recipients = senders.filter((u) => !gone.has(u));
    if (recipients.length) out.push({ threadId: t.id, recipients });
  }
  return out;
}

async function announceDelivered(
  tenantId: string,
  moved: readonly { threadId: string; recipients: string[] }[],
) {
  for (const m of moved)
    await announceThreadEvent(tenantId, {
      kind: "delivered",
      threadId: m.threadId,
      recipientUserIds: m.recipients,
      at: new Date().toISOString(),
    });
}

/**
 * Asks for the link previews of a committed message (2.70). Checked here, with the caller's
 * own settings: nothing is fetched while the academy's `messaging.linkPreviews` is off. An
 * edit always asks (it may have removed a link). A failed hand-off never fails the write.
 */
async function requestUnfurl(
  tenantId: string,
  m: { id: string; threadId: string; body: string },
  edited = false,
) {
  try {
    if (!edited && extractLinks(m.body).length === 0) return;
    if (!(await linkPreviews(tenantId))) return;
    await messagingUnfurl.publish({ tenantId, threadId: m.threadId, messageId: m.id });
  } catch (e) {
    warn("messaging: link preview hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

function createThread(
  em: Em,
  a: Caller,
  input: {
    kind: "direct" | "broadcast" | "group" | "team";
    subject: string;
    members: ThreadMember[];
    athleteIds: string[];
    audience: Thread["audience"];
    involvesMinor: boolean;
    replyToThreadId?: string | null;
  },
): Thread {
  const at = new Date();
  const t = em.create(ThreadRow, {
    id: newPublicId("thread") as never,
    tenantId: a.tenantID as never,
    kind: input.kind,
    subject: input.subject.trim(),
    athleteIds: input.athleteIds,
    audience: input.audience,
    // Everyone answers in a direct, group or team conversation; an announcement is one-way.
    repliesAllowed: input.kind !== "broadcast",
    replyToThreadId: (input.replyToThreadId ?? null) as never,
    involvesMinor: input.involvesMinor,
    createdBy: a.userID as never,
    createdAt: at,
    lastMessageAt: at,
    retainUntil: new Date(messageRetainUntil(at.toISOString(), input.involvesMinor)),
  });
  for (const m of input.members)
    em.create(MemberRow, {
      threadId: t.id as never,
      userId: m.userId as never,
      tenantId: a.tenantID as never,
      kind: m.kind,
      name: m.name,
      addedBy: m.addedBy,
      minor: m.minor,
      lastReadAt: null,
      deliveredAt: null,
    });
  return t;
}

async function post(
  em: Em,
  a: Caller,
  t: Thread,
  members: Member[],
  body: string,
  attachments: AttachmentJson[],
  key: string | null,
  mentionedUserIds: readonly string[] = [],
  replyToMessageId: string | null = null,
): Promise<{ m: Message; intents: NotificationIntent[] }> {
  const why = validateMessage(body, attachments.map(attachmentDraft));
  if (why) throw coded.invalidArgument("messaging_api_invalid_input", why);
  // The academy decides whether a notification carries the first words and the subject.
  const showPreview = await pushPreviews(a.tenantID);
  if (replyToMessageId) {
    fromPublicId("message", replyToMessageId);
    const original = await em.findOne(MessageRow, { id: replyToMessageId as never });
    // Another thread's message is indistinguishable from one that doesn't exist.
    if (!original || original.threadId !== t.id || !live(original))
      throw coded.notFound("messaging_message_not_found", "message not found");
  }
  const at = new Date();
  const me = members.find((x) => x.userId === a.userID);
  const memberIds = new Set(members.map((m) => m.userId as string));
  // Filter mentions: only thread members, not the sender, max 20
  const validMentions = [...new Set(mentionedUserIds)]
    .filter((id) => id !== a.userID && memberIds.has(id))
    .slice(0, 20);
  const m = em.create(MessageRow, {
    id: newPublicId("message") as never,
    tenantId: a.tenantID as never,
    threadId: t.id as never,
    senderUserId: a.userID as never,
    senderKind: me?.kind ?? "staff",
    senderName: await callerName(a),
    body: body.trim(),
    attachments,
    mentions: validMentions.map((id) => fromPublicId("user", id)),
    replyToMessageId: replyToMessageId as never,
    sentAt: at,
    retainUntil: new Date(messageRetainUntil(at.toISOString(), t.involvesMinor)),
  });
  t.lastMessageAt = at;
  if (me) {
    me.lastReadAt = at; // the sender has read up to their own message
    me.deliveredAt = at;
  }
  // A new message brings the thread back for every member who archived it (ACA-449).
  const unarchived = unarchiveForNewMessage(members);
  // Content is not copied into the audit chain: the message store is the evidence.
  await recordAudit(a, a.tenantID, {
    action: "message.sent",
    scopePath: a.grantedPaths[0] ?? "",
    target: {
      type: "message",
      id: m.id,
      label: null,
      parent: { type: "message_thread", id: t.id },
    },
    changes: [
      { field: "attachments", after: attachments.length, class: "internal" },
      { field: "length", after: m.body.length, class: "internal" },
      { field: "mentions", after: validMentions.length, class: "internal" },
      ...(unarchived
        ? [{ field: "unarchived", after: unarchived, class: "internal" as const }]
        : []),
    ],
    idempotencyKey: key,
  });
  const threadMembers = members.map((x) => ({
    userId: x.userId as never,
    kind: x.kind as ParticipantKind,
    name: x.name,
    addedBy: x.addedBy as never,
    minor: x.minor,
  }));
  const mentionPublicIds = validMentions;
  const msgIntents = messageIntents({
    thread: {
      id: t.id as never,
      subject: t.subject,
      members: threadMembers,
      athleteIds: t.athleteIds as never,
    },
    message: {
      id: m.id as never,
      senderUserId: a.userID as never,
      body: m.body,
      attachments: attachments as never,
      sentAt: at.toISOString(),
    },
    senderName: await callerName(a),
    mentionedUserIds: mentionPublicIds,
    showPreview,
  });
  const mIntents = mentionIntents({
    thread: {
      id: t.id as never,
      members: threadMembers,
    },
    message: {
      id: m.id as never,
      senderUserId: a.userID as never,
      body: m.body,
      attachments: attachments as never,
      sentAt: at.toISOString(),
    },
    senderName: await callerName(a),
    mentionedUserIds: mentionPublicIds,
    showPreview,
  });
  // A muted member still gets the message and the stream frame, just no push / email / SMS.
  const gone = await lapsedAthleteMembers(members);
  const intents = unmutedIntents([...msgIntents, ...mIntents], members, at).filter(
    (i) => !gone.has(i.recipientUserId as string),
  );
  return { m, intents };
}

export async function notify(intents: readonly NotificationIntent[]) {
  if (intents.length === 0) return;
  try {
    await notifications.emitIntents({
      intents: intents.map((i) => ({
        category: i.category,
        kind: i.kind,
        dedupeKey: i.dedupeKey,
        recipientUserId: i.recipientUserId,
        athleteId: i.athleteId ?? null,
        title: i.title,
        body: i.body,
        createdAt: i.createdAt,
        data: i.data as unknown as Record<string, string | number | boolean | null>,
      })),
    });
  } catch (e) {
    warn("messaging: notification hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

// --- views -------------------------------------------------------------------------------------------

const live = (m: Message) => m.retainUntil.getTime() > Date.now();

/** Staff, and a safeguarding oversight reader, see the full role line; a family never does. */
const staffView = (v: Viewer, oversight = false): boolean => v.isStaff || v.canOversee || oversight;

function memberDetail(
  m: { userId: string; kind: string; minor: boolean },
  athleteIds: readonly string[],
  ctx: Ctx | null,
  /** From `staffView(viewer)`. */
  staff: boolean,
): string {
  // A family viewer sees "Guardian" for a guardian and nothing for anyone else: the role line names
  // children (and titles), and another child's first name never reaches a family (MB-4c).
  if (!staff) return m.kind === "guardian" ? "Guardian" : "";
  if (m.kind === "guardian") {
    const kids = (ctx?.athletes ?? []).filter(
      (x) => athleteIds.includes(x.id) && x.guardianUserIds.includes(m.userId),
    );
    return kids.length ? `${kids.map((x) => x.firstName).join(" & ")}'s guardian` : "Guardian";
  }
  if (m.kind === "athlete") return m.minor ? "Athlete (under 18)" : "Athlete";
  const p = ctx?.people.find((x) => x.userId === m.userId);
  if (p?.staffId) return p.title === "head_coach" ? "Head coach" : "Coach";
  return "Academy office";
}

async function detail(
  em: Em,
  v: Viewer,
  t: Thread,
  oversight: boolean,
  withMessages: true,
): Promise<ThreadDetailWire>;
async function detail(
  em: Em,
  v: Viewer,
  t: Thread,
  oversight: boolean,
  withMessages: false,
): Promise<ThreadSummaryWire>;
async function detail(
  em: Em,
  v: Viewer,
  t: Thread,
  oversight: boolean,
  withMessages: boolean,
): Promise<ThreadDetailWire | ThreadSummaryWire> {
  const me = v.a.userID;
  const members = await em.find(MemberRow, { threadId: t.id as never });
  const msgs = (
    await em.find(MessageRow, { threadId: t.id as never }, { orderBy: { sentAt: "asc" } })
  ).filter(live);
  const ids = msgs.map((m) => m.id as string);
  const hidden = ids.length ? await em.find(HiddenRow, { messageId: { $in: ids as never[] } }) : [];
  const reports = ids.length
    ? await em.find(ReportRow, { messageId: { $in: ids as never[] } })
    : [];
  const edits = ids.length
    ? await em.find(
        EditRow,
        { messageId: { $in: ids as never[] } },
        { orderBy: { editedAt: "asc" } },
      )
    : [];
  const latest = new Map(edits.map((e) => [e.messageId as string, e]));
  const bodyOf = (m: Message) => latest.get(m.id)?.body ?? m.body;
  const hiddenFor = (m: Message) =>
    hidden.filter((h) => h.messageId === m.id).map((h) => h.userId as string);
  const visible = msgs.filter((m) => oversight || !hiddenFor(m).includes(me));
  const member = members.find((x) => x.userId === me);
  const ctx = t.athleteIds.length
    ? await safety.careContext({
        athleteIds: t.athleteIds.slice(0, 50),
        userIds: members.map((x) => x.userId),
      })
    : null;
  const names = new Map((ctx?.athletes ?? []).map((x) => [x.id, fullName(x)]));
  const dom = {
    members: members.map((x) => ({
      userId: x.userId as never,
      kind: x.kind as ParticipantKind,
      name: x.name,
      addedBy: x.addedBy as never,
      minor: x.minor,
    })),
    kind: t.kind as never,
    repliesAllowed: t.repliesAllowed,
    createdBy: t.createdBy as never,
  };
  const last = visible[visible.length - 1];
  const summary: ThreadSummaryWire = {
    id: t.id,
    kind: t.kind,
    subject: t.subject,
    audience: t.audience ?? null,
    members: members.map((x) => ({
      userId: x.userId,
      name: x.name,
      kind: x.kind,
      copied: x.addedBy === "system",
      detail: memberDetail(x, t.athleteIds, ctx, staffView(v, oversight)),
    })),
    athletes: t.athleteIds.map((id) => ({ id, name: names.get(id) ?? "Athlete" })),
    lastMessage: last
      ? {
          preview: bodyOf(last).trim()
            ? bodyOf(last).trim().slice(0, 120)
            : last.attachments.length > 0 && last.attachments.every(isVoiceNote)
              ? "Voice message"
              : `${last.attachments.length} attachment${last.attachments.length === 1 ? "" : "s"}`,
          senderName: last.senderName,
          sentAt: last.sentAt.toISOString(),
        }
      : null,
    unread: member
      ? unreadIn(
          visible.map((m) => ({
            senderUserId: m.senderUserId as never,
            sentAt: m.sentAt.toISOString(),
            hiddenFor: hiddenFor(m) as never,
          })),
          me,
          member.lastReadAt?.toISOString(),
        )
      : 0,
    involvesMinor: t.involvesMinor,
    postBlocked: member
      ? checkCanPost(dom, me)
      : "You're reading this through safeguarding oversight",
    canReplyPrivately:
      !!member && t.kind === "broadcast" && !t.repliesAllowed && t.createdBy !== me,
    replyToThreadId: t.replyToThreadId ?? null,
    retainUntil: t.retainUntil.toISOString(),
    oversight: oversight && !member,
    muted: !!member && isMuted(member, new Date()),
    mutedUntil:
      member && isMuted(member, new Date()) ? (member.mutedUntil?.toISOString() ?? null) : null,
    canMute: !!member && checkCanMute(member) === null,
    pinned: !!member?.pinnedAt,
    archived: !!member?.archivedAt,
  };
  if (!withMessages) return summary;
  const reactions = visible.length
    ? await em.find(ReactionRow, { messageId: { $in: visible.map((m) => m.id) as never[] } })
    : [];
  const memberName = new Map(members.map((x) => [x.userId as string, x.name]));
  const window = await editWindowMinutes(v.a.tenantID);
  const now = new Date();
  const byId = new Map(visible.map((m) => [m.id as string, m]));
  const marks = Object.fromEntries(
    members.filter((x) => x.lastReadAt).map((x) => [x.userId, x.lastReadAt!.toISOString()]),
  );
  const delivered = Object.fromEntries(
    members.filter((x) => x.deliveredAt).map((x) => [x.userId, x.deliveredAt!.toISOString()]),
  );
  const links = visible.length
    ? await em.find(
        LinkRow,
        { messageId: { $in: visible.map((m) => m.id) as never[] } },
        { orderBy: { position: "asc" } },
      )
    : [];
  const copied = members.filter((x) => x.addedBy === "system").map((x) => x.name);
  const everyone = "Everyone in this conversation sees every reply.";
  return {
    ...summary,
    messages: visible.map((m) => {
      const mine = m.senderUserId === me;
      const receipts = mine
        ? readReceipts(
            dom,
            { senderUserId: m.senderUserId as never, sentAt: m.sentAt.toISOString() },
            marks,
            delivered,
          )
        : [];
      return {
        id: m.id,
        threadId: t.id,
        sender: { userId: m.senderUserId, name: m.senderName, kind: m.senderKind },
        mine,
        body: bodyOf(m),
        attachments: m.attachments,
        mentions: oversight ? [] : (m.mentions as string[]).map((uuid) => toPublicId("user", uuid)),
        sentAt: m.sentAt.toISOString(),
        replyTo: (() => {
          const o = m.replyToMessageId ? byId.get(m.replyToMessageId) : undefined;
          return replyQuote(
            o && {
              id: o.id,
              senderName: o.senderName,
              body: bodyOf(o),
              attachments: o.attachments.length,
            },
          );
        })(),
        reactions: summarizeReactions(
          reactions.filter((r) => r.messageId === m.id),
          me,
          (id) => memberName.get(id) ?? "Former member",
        ),
        edited: latest.has(m.id),
        editedAt: latest.get(m.id)?.editedAt.toISOString() ?? null,
        canEdit: !!member && checkCanEdit(m, me, now, window) === null,
        revisions: oversight
          ? [
              { body: m.body, at: m.sentAt.toISOString() },
              ...edits
                .filter((e) => e.messageId === m.id)
                .map((e) => ({ body: e.body, at: e.editedAt.toISOString() })),
            ]
          : [],
        links: links
          .filter((l) => l.messageId === m.id)
          .map((l) => ({
            url: l.url,
            host: l.host,
            title: l.title,
            description: l.description ?? null,
            siteName: l.siteName ?? null,
            imageFileId: l.imageFileId ?? null,
          })),
        receipts,
        receiptSummary: mine ? receiptSummary(receipts) : null,
        delivery: mine ? deliveryState(receipts) : null,
        canHide: !!member && !mine && checkCanHide(member.kind as ParticipantKind) === null,
        canReport: !!member && !mine,
        reportedByMe: reports.some((r) => r.messageId === m.id && r.userId === me),
        reportCount: oversight ? reports.filter((r) => r.messageId === m.id).length : 0,
      };
    }),
    notice: copied.length
      ? `${copied.join(" and ")} ${copied.length === 1 ? "is" : "are"} copied — a guardian is always included when staff message an athlete under 18.${isGroupKind(t.kind) ? ` ${everyone}` : ""}`
      : t.kind === "broadcast"
        ? "Sent to guardians and adult athletes. Replies go privately to the sender."
        : t.kind === "team"
          ? `A team conversation with guardians and adult athletes. ${everyone}`
          : t.kind === "group"
            ? everyone
            : null,
  };
}

/** Member, or the DSL's oversight (each oversight read is logged). */
async function readable(em: Em, v: Viewer, id: string): Promise<{ t: Thread; oversight: boolean }> {
  fromPublicId("thread", id);
  const t = await em.findOne(ThreadRow, { id: id as never });
  if (!t) throw coded.notFound("messaging_conversation_not_found", "conversation not found");
  if (await myMember(em, v.a.userID, t.id, v.selfAthleteId)) return { t, oversight: false };
  if (v.canOversee) {
    await recordAudit(v.a, v.a.tenantID, {
      action: "record.viewed",
      scopePath: v.a.grantedPaths[0] ?? "",
      target: { type: "message_thread", id: t.id, label: null },
      reason: "Safeguarding oversight",
    });
    return { t, oversight: true };
  }
  throw coded.notFound("messaging_conversation_not_found", "conversation not found");
}

// --- endpoints ---------------------------------------------------------------------------------------

export const messageInbox = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/messages" },
  async (q: {
    folder?: Query<string>;
    scope?: Query<string>;
    q?: Query<string>;
  }): Promise<InboxWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      const oversight = q.scope === "oversight";
      if (oversight && !v.canOversee)
        throw coded.permissionDenied(
          "messaging_missing_permission_messages_oversee",
          "missing permission messages.oversee",
        );
      const ctx = v.canSend ? await contextFor(v) : null;
      let moved: { threadId: string; recipients: string[] }[] = [];
      const inbox = await withTenant(await getOrm(), a, async (em) => {
        const mine = await myMembers(em, a.userID, null, v.selfAthleteId);
        const threads = oversight
          ? await em.find(ThreadRow, {}, { orderBy: { lastMessageAt: "desc" }, limit: 200 })
          : mine.length
            ? await em.find(
                ThreadRow,
                { id: { $in: mine.map((m) => m.threadId) as never[] } },
                { orderBy: { lastMessageAt: "desc" } },
              )
            : [];
        let out: ThreadSummaryWire[] = [];
        for (const t of threads) out.push(await detail(em, v, t, oversight, false));
        const needle = q.q?.trim().toLowerCase();
        if (needle)
          out = out.filter(
            (t) =>
              t.subject.toLowerCase().includes(needle) ||
              t.members.some((m) => m.name.toLowerCase().includes(needle)),
          );
        if (!oversight) {
          out = out.filter((t) => inThreadFolder(t, q.folder));
          // Stable: pinned first, otherwise the newest-first order above.
          out.sort((x, y) => Number(y.pinned) - Number(x.pinned));
          // Fetching the inbox is a delivery: this device now holds what these threads carry.
          moved = await markDeliveredIn(em, a.userID, mine, threads);
        }
        const teams = new Map<string, { label: string; ids: CareAthlete[] }>();
        for (const x of ctx?.athletes ?? [])
          for (const t of x.teams)
            if (
              can(a, "messages.broadcast", null) ||
              allowedOn(a, "messages.broadcast", {
                type: "team",
                id: t.teamId,
                scopePath: t.teamPath,
                ownerIds: [t.teamId],
              })
            ) {
              const cur = teams.get(t.teamId) ?? { label: t.teamName, ids: [] };
              cur.ids.push(x);
              teams.set(t.teamId, cur);
            }
        await withAvatars(out);
        return {
          threads: out,
          unread: out.reduce((n, t) => n + t.unread, 0),
          canCompose: v.canSend || v.canReply,
          canBroadcast: teams.size > 0,
          broadcastTargets: [...teams].map(([teamId, t]) => ({
            teamId,
            label: t.label,
            recipients: broadcastRecipients(
              t.ids.map((x) => ({
                athleteUserId: x.athleteUserId,
                age: x.age,
                guardianUserIds: x.guardianUserIds,
              })),
            ).length,
          })),
          canGroup: v.canSend,
          canOversee: v.canOversee,
        };
      });
      await announceDelivered(a.tenantID, moved);
      return inbox;
    }),
);

/**
 * A device reports that it received new messages (a stream frame or a push arrived) without
 * opening them (2.70): one thread, or every thread of the caller with something new. Moves
 * the caller's delivery mark only; a repeat is a no-op. Never a read.
 */
export const markDelivered = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/messages/delivered" },
  async (req: { threadId?: string | null }): Promise<{ threads: number }> =>
    guard(async () => {
      const a = await gatedCaller();
      if (req.threadId) fromPublicId("thread", req.threadId);
      const moved = await withTenant(await getOrm(), a, async (em) => {
        const mine = await myMembers(em, a.userID, req.threadId);
        // Not a member (or no such thread) reads the same as nothing to mark.
        if (req.threadId && mine.length === 0)
          throw coded.notFound("messaging_conversation_not_found", "conversation not found");
        if (mine.length === 0) return [];
        const threads = await em.find(ThreadRow, {
          id: { $in: mine.map((m) => m.threadId) as never[] },
        });
        return markDeliveredIn(em, a.userID, mine, threads);
      });
      await announceDelivered(a.tenantID, moved);
      return { threads: moved.length };
    }),
);

/** Opening a thread marks it read for the caller. */
export const messageThread = api(
  { expose: true, auth: true, method: "GET", path: "/messages/threads/:threadId", sensitive: true },
  async ({ threadId }: { threadId: string }): Promise<ThreadDetailWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      return withTenant(await getOrm(), a, async (em) => {
        const { t, oversight } = await readable(em, v, threadId);
        const me = oversight ? null : await myMember(em, a.userID, t.id, v.selfAthleteId);
        if (me) {
          const previous = me.lastReadAt ?? null;
          me.lastReadAt = new Date();
          me.deliveredAt = me.lastReadAt;
          await em.flush();
          await recordReads(em, a.tenantID, t.id as string, a.userID, previous, me.lastReadAt);
        }
        const [thread] = await withAvatars([await detail(em, v, t, oversight, true)]);
        return thread!;
      });
    }),
);

export const messageContacts = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/messages/contacts" },
  async (q: { q?: Query<string> }): Promise<{ contacts: ContactWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      const all = contactsFor(v, await contextFor(v));
      const needle = q.q?.trim().toLowerCase();
      return { contacts: needle ? all.filter((c) => c.name.toLowerCase().includes(needle)) : all };
    }),
);

export const previewThread = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/messages/preview" },
  async (req: {
    userIds: string[];
    /** Plan a group conversation (2.70) instead of a direct thread. */
    group?: boolean;
  }): Promise<{
    ok: boolean;
    reason: string | null;
    notice: string | null;
    members: MemberWire[];
  }> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      const ctx = await contextFor(v);
      const { plan: p, about } = await plan(v, ctx, req.userIds, null, req.group === true);
      // The same role line and avatar the thread will show once it exists (MB-4): the preview
      // used its own wording ("Guardian (copied)", "Staff") that the thread then contradicted.
      const [out] = await withAvatars([
        {
          ok: p.ok,
          reason: p.reason,
          notice: p.notice,
          members: p.members.map((m) => ({
            userId: m.userId,
            name: m.name,
            kind: m.kind,
            copied: m.addedBy === "system",
            detail: memberDetail(m, about, ctx, staffView(v)),
          })),
        },
      ]);
      return out!;
    }),
);

export const startThread = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/messages/threads" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    subject: string;
    userIds: string[];
    athleteId?: string | null;
    body: string;
    /** Files already uploaded to the files service. */
    fileIds?: string[];
    /** Public user ids to mention (thread members only, max 20, validated). */
    mentions?: string[];
  }): Promise<ThreadDetailWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      const why = validateSubject(req.subject);
      if (why) throw coded.invalidArgument("messaging_api_invalid_input", why);
      const {
        plan: p,
        about,
        involvesMinor,
      } = await plan(v, await contextFor(v), req.userIds, req.athleteId);
      if (!p.ok)
        throw coded.failedPrecondition(
          "messaging_api_not_allowed_now",
          p.reason ?? "This conversation isn't allowed",
        );
      return runThreadWrite(a, v, "startThread", req.idempotencyKey, async (em) => {
        const t = createThread(em, a, {
          kind: "direct",
          subject: req.subject,
          members: p.members,
          athleteIds: about,
          audience: null,
          involvesMinor,
        });
        return { t, body: req.body, fileIds: req.fileIds, mentions: req.mentions };
      });
    }),
);

/** Create a thread and its first message in one transaction, then notify. */
async function runThreadWrite(
  a: Caller,
  v: Viewer,
  op: string,
  key: string | undefined,
  make: (em: Em) => Promise<{ t: Thread; body: string; fileIds?: string[]; mentions?: string[] }>,
): Promise<ThreadDetailWire> {
  const intents: NotificationIntent[] = [];
  let threadId = "";
  let members: Member[] = [];
  const out = await idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key },
    async () =>
      withTenant(await getOrm(), a, async (em) => {
        await rememberTenant(em, a.tenantID);
        const { t, body, fileIds, mentions } = await make(em);
        await em.flush();
        threadId = t.id;
        const mems = await em.find(MemberRow, { threadId: t.id as never });
        members = mems;
        const files_ = await attachmentsFor(a, fileIds, t.id, await reachedMembers(mems));
        const r = await post(em, a, t, mems, body, files_, key ?? null, mentions ?? []);
        intents.push(...r.intents);
        await recordAudit(a, a.tenantID, {
          action: "message_thread.created",
          scopePath: a.grantedPaths[0] ?? "",
          target: {
            type: "message_thread",
            id: t.id,
            label:
              t.kind === "broadcast"
                ? (t.audience?.label ?? "Broadcast")
                : t.kind === "team"
                  ? (t.audience?.label ?? "Team conversation")
                  : null,
            athleteId: t.athleteIds.length === 1 ? t.athleteIds[0]! : null,
          },
          changes: [
            { field: "kind", after: t.kind, class: "internal" },
            { field: "members", after: mems.length, class: "internal" },
            {
              field: "copiedGuardians",
              after: mems.filter((m) => m.addedBy === "system").length,
              class: "internal",
            },
            { field: "involvesMinor", after: t.involvesMinor, class: "internal" },
          ],
          idempotencyKey: key ?? null,
        });
        await em.flush();
        return detail(em, v, t, false, true);
      }),
  );
  await notify(intents);
  // The sender's other devices must update too, so all members are recipients.
  await announceThreadEvent(a.tenantID, {
    kind: "message",
    threadId,
    messageId: out.messages[0]?.id,
    recipientUserIds: await reachedMembers(members),
    at: new Date().toISOString(),
  });
  if (out.messages[0]) await requestUnfurl(a.tenantID, out.messages[0]);
  return out;
}

/**
 * A team's audience for an announcement or a team conversation: the caller (staff) plus each
 * minor's guardians and the adult athletes. A minor is never a member. Needs
 * `messages.broadcast` on the team.
 */
async function teamAudience(a: Caller, teamId: string) {
  fromPublicId("team", teamId);
  const ctx = await safety.careContext({ teamIds: [teamId], allStaff: false });
  const team = ctx.athletes.flatMap((x) => x.teams).find((t) => t.teamId === teamId);
  if (!team) throw coded.notFound("messaging_team_not_found", "team not found");
  if (
    !can(a, "messages.broadcast", team.teamPath) &&
    !allowedOn(a, "messages.broadcast", {
      type: "team",
      id: team.teamId,
      scopePath: team.teamPath,
      ownerIds: [team.teamId],
    })
  )
    throw coded.permissionDenied(
      "messaging_missing_permission_messages_broadcast",
      "missing permission messages.broadcast",
    );
  const names = new Map(ctx.people.map((p) => [p.userId, p.name]));
  const recipients = broadcastRecipients(
    ctx.athletes.map((x) => ({
      athleteUserId: x.athleteUserId,
      age: x.age,
      guardianUserIds: x.guardianUserIds,
    })),
  ).filter((r) => r.userId !== a.userID);
  if (recipients.length === 0)
    throw coded.failedPrecondition(
      "messaging_nobody_on_this_team_can_receive_messages",
      "Nobody on this team can receive messages yet",
    );
  const members: ThreadMember[] = [
    {
      userId: a.userID as never,
      kind: "staff",
      name: await callerName(a),
      addedBy: "creator",
      minor: false,
    },
    ...recipients.map((r) => ({
      userId: r.userId as never,
      kind: r.kind,
      name: names.get(r.userId) ?? (r.kind === "athlete" ? "Athlete" : "Guardian"),
      addedBy: "creator" as const,
      minor: false,
    })),
  ];
  return { ctx, team, members };
}

/**
 * The subject a new chat group or channel is stored under, the academy's naming rule applied
 * (ACA-1841) and the result checked like any subject (a prefix can make it too long). Called only
 * after the caller's permission is checked, so a caller who may not create learns nothing of the
 * rules.
 */
async function namedSubject(
  tenantId: string,
  kind: "group" | "channel",
  typed: string,
  namePrefix: string | null | undefined,
): Promise<string> {
  const subject = await subjectOnCreate(tenantId, kind, typed, namePrefix);
  const why = validateSubject(subject);
  if (why) throw coded.invalidArgument("messaging_api_invalid_input", why);
  return subject;
}

/**
 * Starts a conversation where every member sees every reply (2.70): a `team` conversation
 * (`teamId`: the team's guardians and adult athletes, `messages.broadcast` on the team) or a
 * `group` of chosen people (`userIds`: staff only, the guardian copy for every minor). A
 * family is never in one without staff. `namePrefix` (ACA-1841): one of the academy's naming
 * rules kept in front of the subject (a channel prefix for a team, a chat-group prefix for people).
 */
export const startGroup = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/messages/groups" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    subject: string;
    /** A team conversation. Exactly one of `teamId` / `userIds`. */
    teamId?: string | null;
    /** A group of chosen people (two or more). */
    userIds?: string[];
    athleteId?: string | null;
    body: string;
    fileIds?: string[];
    /** Public user ids to mention (thread members only, max 20, validated). */
    mentions?: string[];
    /**
     * The naming-rule prefix staff kept (ACA-1841), in front of the subject, never twice; it must
     * be one the academy offers. Omit to keep the subject exactly as typed.
     */
    namePrefix?: string | null;
  }): Promise<ThreadDetailWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      const why = validateSubject(req.subject);
      if (why) throw coded.invalidArgument("messaging_api_invalid_input", why);
      const picked = req.userIds ?? [];
      if (!!req.teamId === picked.length > 0)
        throw coded.invalidArgument(
          "messaging_choose_team_or_people_for_this_conversation",
          "Choose a team or the people for this conversation",
        );
      if (req.teamId) {
        const { ctx, team, members } = await teamAudience(a, req.teamId);
        if (members.length > MAX_TEAM_MEMBERS)
          throw coded.failedPrecondition(
            "messaging_team_conversation_holds_up_to_people_send",
            `A team conversation holds up to ${MAX_TEAM_MEMBERS} people — send an announcement instead`,
          );
        // After the permission check inside `teamAudience`: a caller who may not start the
        // conversation learns nothing of the naming rules.
        const subject = await namedSubject(a.tenantID, "channel", req.subject, req.namePrefix);
        return runThreadWrite(a, v, "startGroup", req.idempotencyKey, async (em) => ({
          t: createThread(em, a, {
            kind: "team",
            subject,
            members,
            athleteIds: ctx.athletes.map((x) => x.id),
            audience: { kind: "team", teamId: team.teamId, label: team.teamName },
            involvesMinor: ctx.athletes.some((x) => x.age < 18),
          }),
          body: req.body,
          fileIds: req.fileIds,
          mentions: req.mentions,
        }));
      }
      if (!v.canSend)
        throw coded.permissionDenied(
          "messaging_only_staff_can_start_group_conversation",
          "Only staff can start a group conversation",
        );
      const {
        plan: p,
        about,
        involvesMinor,
      } = await plan(v, await contextFor(v), picked, req.athleteId, true);
      if (!p.ok)
        throw coded.failedPrecondition(
          "messaging_api_not_allowed_now",
          p.reason ?? "This conversation isn't allowed",
        );
      // After the staff and audience checks above, the same as the team path.
      const subject = await namedSubject(a.tenantID, "group", req.subject, req.namePrefix);
      return runThreadWrite(a, v, "startGroup", req.idempotencyKey, async (em) => ({
        t: createThread(em, a, {
          kind: "group",
          subject,
          members: p.members,
          athleteIds: about,
          audience: null,
          involvesMinor,
        }),
        body: req.body,
        fileIds: req.fileIds,
        mentions: req.mentions,
      }));
    }),
);

export const sendBroadcast = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/messages/broadcasts" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    subject: string;
    teamId: string;
    body: string;
    fileIds?: string[];
    /**
     * The academy's channel prefix staff kept (naming rules, ACA-1841), in front of the subject,
     * never twice. Omit to keep the subject exactly as typed.
     */
    namePrefix?: string | null;
  }): Promise<ThreadDetailWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      fromPublicId("team", req.teamId);
      const why = validateSubject(req.subject);
      if (why) throw coded.invalidArgument("messaging_api_invalid_input", why);
      const { ctx, team, members } = await teamAudience(a, req.teamId);
      // After the permission check inside `teamAudience`.
      const subject = await namedSubject(a.tenantID, "channel", req.subject, req.namePrefix);
      return runThreadWrite(a, v, "sendBroadcast", req.idempotencyKey, async (em) => ({
        t: createThread(em, a, {
          kind: "broadcast",
          subject,
          members,
          athleteIds: ctx.athletes.map((x) => x.id),
          audience: { kind: "team", teamId: team.teamId, label: team.teamName },
          involvesMinor: ctx.athletes.some((x) => x.age < 18),
        }),
        body: req.body,
        fileIds: req.fileIds,
      }));
    }),
);

export const sendMessage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/messages/threads/:threadId/messages",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    threadId: string;
    body: string;
    fileIds?: string[];
    /** Public user ids to mention (thread members only, max 20, validated). */
    mentions?: string[];
    /** The message in this thread being answered (2.70). */
    replyToMessageId?: string | null;
  }): Promise<MessageWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      const intents: NotificationIntent[] = [];
      let threadId = "";
      let messageId = "";
      let members: Member[] = [];
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendMessage",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const { t, oversight } = await readable(em, v, req.threadId);
            threadId = t.id;
            const mems = await em.find(MemberRow, { threadId: t.id as never });
            members = mems;
            const why = oversight
              ? "You're reading this through safeguarding oversight"
              : checkCanPost(
                  {
                    members: mems.map((x) => ({
                      userId: x.userId as never,
                      kind: x.kind as ParticipantKind,
                      name: x.name,
                      addedBy: x.addedBy as never,
                      minor: x.minor,
                    })),
                    kind: t.kind as never,
                    repliesAllowed: t.repliesAllowed,
                    createdBy: t.createdBy as never,
                  },
                  a.userID,
                );
            if (why) throw coded.failedPrecondition("messaging_api_not_allowed_now", why);
            const att = await attachmentsFor(a, req.fileIds, t.id, await reachedMembers(mems));
            const r = await post(
              em,
              a,
              t,
              mems,
              req.body,
              att,
              req.idempotencyKey,
              req.mentions ?? [],
              req.replyToMessageId ?? null,
            );
            messageId = r.m.id;
            intents.push(...r.intents);
            await em.flush();
            const d = await detail(em, v, t, false, true);
            return d.messages.find((m) => m.id === r.m.id)!;
          }),
      );
      await notify(intents);
      await announceThreadEvent(a.tenantID, {
        kind: "message",
        threadId,
        messageId,
        recipientUserIds: await reachedMembers(members),
        at: new Date().toISOString(),
      });
      await requestUnfurl(a.tenantID, out);
      return out;
    }),
);

/** A broadcast recipient answers the sender only (a new direct thread, guardian rules apply). */
export const replyPrivately = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/messages/threads/:threadId/reply-privately",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    threadId: string;
    body: string;
  }): Promise<ThreadDetailWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      const src = await withTenant(await getOrm(), a, async (em) => {
        const { t, oversight } = await readable(em, v, req.threadId);
        if (oversight || t.kind !== "broadcast" || t.createdBy === a.userID)
          throw coded.failedPrecondition(
            "messaging_private_replies_are_for_announcement_recipients",
            "Private replies are for announcement recipients",
          );
        return t;
      });
      const own = [...v.childIds, ...(v.selfAthleteId ? [v.selfAthleteId] : [])];
      const about = src.athleteIds.find((x) => own.includes(x)) ?? null;
      // The caller's own athlete record too: their age decides the guardian copy (ACA-3649).
      const ctx = await safety.careContext({
        athleteIds: [
          ...new Set([...(about ? [about] : []), ...(v.selfAthleteId ? [v.selfAthleteId] : [])]),
        ],
        userIds: [src.createdBy],
        allStaff: true,
      });
      const sender = ctx.people.find((p) => p.userId === src.createdBy);
      const athletes = new Map(ctx.athletes.map((x) => [x.id, x]));
      // A missing own athlete record fails closed (ACA-3649).
      const self: ThreadCandidate = {
        ...selfParticipant(v, ctx, "guardian"),
        name: await callerName(a),
      };
      const p = planDirectThread(
        self,
        [{ userId: src.createdBy, kind: "staff", name: sender?.name ?? "Coach" }],
        {},
      );
      if (!p.ok)
        throw coded.failedPrecondition(
          "messaging_api_not_allowed_now",
          p.reason ?? "This reply isn't allowed",
        );
      return runThreadWrite(a, v, "replyPrivately", req.idempotencyKey, async (em) => ({
        t: createThread(em, a, {
          kind: "direct",
          subject: `Re: ${src.subject}`.slice(0, 120),
          members: p.members,
          athleteIds: about ? [about] : [],
          audience: null,
          involvesMinor: p.involvesMinor || (about ? (athletes.get(about)?.age ?? 99) < 18 : false),
          replyToThreadId: src.id,
        }),
        body: req.body,
      }));
    }),
);

export const markThreadRead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/messages/threads/:threadId/read",
  },
  async ({ threadId }: { threadId: string }): Promise<{ unread: number }> =>
    guard(async () => {
      const a = await gatedCaller();
      fromPublicId("thread", threadId);
      return withTenant(await getOrm(), a, async (em) => {
        const me = await myMember(em, a.userID, threadId);
        if (!me) throw coded.notFound("messaging_conversation_not_found", "conversation not found");
        const previous = me.lastReadAt ?? null;
        me.lastReadAt = new Date();
        me.deliveredAt = me.lastReadAt;
        await em.flush();
        await recordReads(em, a.tenantID, threadId, a.userID, previous, me.lastReadAt);
        const members = await em.find(MemberRow, { threadId: threadId as never });
        await announceThreadEvent(a.tenantID, {
          kind: "read",
          threadId,
          recipientUserIds: await reachedMembers(members),
          at: new Date().toISOString(),
        });
        return { unread: 0 };
      });
    }),
);

/** The caller mutes (8 h / 1 week / forever) or unmutes one thread; a repeat is a no-op. */
export const muteThread = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/messages/threads/:threadId/mute",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    threadId: string;
    until: string;
  }): Promise<{ muted: boolean; mutedUntil: string | null }> =>
    guard(async () => {
      const a = await gatedCaller();
      fromPublicId("thread", req.threadId);
      if (!(MUTE_CHOICES as readonly string[]).includes(req.until))
        throw coded.invalidArgument(
          "messaging_until_must_be_8h_1w_forever",
          "until must be 8h, 1w, forever or off",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "muteThread",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const me = await myMember(em, a.userID, req.threadId);
            if (!me)
              throw coded.notFound("messaging_conversation_not_found", "conversation not found");
            const why = checkCanMute(me);
            if (why) throw coded.failedPrecondition("messaging_api_not_allowed_now", why);
            me.mutedUntil = muteUntil(req.until as MuteChoice, new Date());
            await em.flush();
            return {
              muted: me.mutedUntil !== null,
              mutedUntil: me.mutedUntil?.toISOString() ?? null,
            };
          }),
      );
    }),
);

/** Guardians / athletes only: removes it from their own view. Staff can't delete. */
export const hideMessage = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/messages/:messageId/hide" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    messageId: string;
  }): Promise<{ hidden: boolean }> =>
    guard(async () => {
      const a = await gatedCaller();
      fromPublicId("message", req.messageId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "hideMessage",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const m = await em.findOne(MessageRow, { id: req.messageId as never });
            const me = m ? await myMember(em, a.userID, m.threadId) : null;
            if (!m || !me || !live(m))
              throw coded.notFound("messaging_message_not_found", "message not found");
            const why = checkCanHide(me.kind as ParticipantKind);
            if (why) throw coded.permissionDenied("messaging_api_permission_denied", why);
            if (
              !(await em.findOne(HiddenRow, {
                messageId: m.id as never,
                userId: a.userID as never,
              }))
            ) {
              em.create(HiddenRow, {
                messageId: m.id as never,
                userId: a.userID as never,
                tenantId: a.tenantID as never,
                at: new Date(),
              });
              await recordAudit(a, a.tenantID, {
                action: "message.hidden",
                scopePath: a.grantedPaths[0] ?? "",
                target: {
                  type: "message",
                  id: m.id,
                  label: null,
                  parent: { type: "message_thread", id: m.threadId },
                },
                idempotencyKey: req.idempotencyKey,
              });
            }
            return { hidden: true };
          }),
      );
    }),
);

/** Raises a safeguarding concern quoting the message; the reporter gets a receipt only. */
export const reportMessage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/messages/:messageId/report",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    messageId: string;
    note: string;
    athleteId?: string;
  }): Promise<{ concernRef: string; message: string }> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      fromPublicId("message", req.messageId);
      const why = validateReport(req.note);
      if (why) throw coded.invalidArgument("messaging_api_invalid_input", why);
      const { m, t } = await withTenant(await getOrm(), a, async (em) => {
        const found = await em.findOne(MessageRow, { id: req.messageId as never });
        const me = found ? await myMember(em, a.userID, found.threadId, v.selfAthleteId) : null;
        if (!found || !me || !live(found))
          throw coded.notFound("messaging_message_not_found", "message not found");
        if (found.senderUserId === a.userID)
          throw coded.failedPrecondition(
            "messaging_you_cannot_report_your_own_message",
            "You can't report your own message",
          );
        return { m: found, t: await em.findOneOrFail(ThreadRow, { id: found.threadId as never }) };
      });
      const own = [...v.childIds, ...(v.selfAthleteId ? [v.selfAthleteId] : [])];
      const athleteId =
        req.athleteId ?? t.athleteIds.find((x) => own.includes(x)) ?? t.athleteIds[0];
      if (!athleteId || !t.athleteIds.includes(athleteId))
        throw coded.invalidArgument(
          "messaging_choose_which_athlete_this_is_about",
          "Choose which athlete this is about",
        );
      // Safety's own write (its rules, DSL routing, audit); a derived key makes a retry safe.
      const receipt = await safety.raiseConcern({
        idempotencyKey: `report:${req.idempotencyKey}`.slice(0, 128),
        athleteId,
        category: "online",
        severity: "high",
        summary: reportConcernSummary({
          reporterNote: req.note,
          senderName: m.senderName,
          sentAt: m.sentAt.toISOString(),
          body: m.body,
        }),
      });
      // NL11: set only when this call filed a new report (never on a replay or a repeat).
      let reports = 0;
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "reportMessage",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            if (
              !(await em.findOne(ReportRow, {
                messageId: m.id as never,
                userId: a.userID as never,
              }))
            ) {
              em.create(ReportRow, {
                messageId: m.id as never,
                userId: a.userID as never,
                tenantId: a.tenantID as never,
                at: new Date(),
                concernRef: receipt.reference,
              });
              await em.flush();
              reports = await em.count(ReportRow, { messageId: m.id as never });
            }
            await recordAudit(a, a.tenantID, {
              action: "message.reported",
              scopePath: a.grantedPaths[0] ?? "",
              target: {
                type: "message",
                id: m.id,
                label: null,
                parent: { type: "message_thread", id: t.id },
              },
              changes: [{ field: "concernRef", after: receipt.reference, class: "special" }],
              idempotencyKey: req.idempotencyKey,
            });
            return {
              concernRef: receipt.reference,
              // Truthful when the academy has no safeguarding lead: nobody can read it yet.
              message: receipt.noLead
                ? `Thanks. Your academy has no safeguarding lead yet, so nobody can read this report${receipt.ownerTold ? ", and the academy's owner has been told" : ". Please tell the academy's owner"}. Reference ${receipt.reference}. If a child is in danger now, call the emergency services.`
                : `Thanks — the safeguarding lead (${receipt.routedTo}) has it. Reference ${receipt.reference}.`,
            };
          }),
      );
      if (reports > 0) await tellOverseers(a, m, reports);
      return out;
    }),
);

/**
 * NL11: the people who oversee messages (restricted `messages.oversee`, the DSL rota) get an inbox
 * pointer to the reported thread (rules: report-notices.ts). Best effort, after the commit.
 */
async function tellOverseers(
  a: Caller,
  m: { id: unknown; threadId: unknown; senderUserId: unknown },
  reports: number,
): Promise<void> {
  try {
    const { holders } = await iam.permissionHolders({ permission: "messages.oversee" });
    // sendIntents keeps the notice's own channel list (in-app only); `notify` here doesn't.
    await sendIntents(
      (r, o) => notifications.emitIntents(r, o),
      reportNotices({
        messageId: m.id as string,
        threadId: m.threadId as string,
        reports,
        reporterUserId: a.userID,
        senderUserId: m.senderUserId as string,
        overseerUserIds: holders.map((h) => h.userId),
        at: new Date().toISOString(),
      }),
      "messaging",
    );
  } catch (e) {
    warn("messaging: report notice not sent", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}

// --- chat: reactions, edits, pin / archive (2.70) ------------------------------------------------------

/** A live message in a thread the caller is a member of (oversight readers can't act on it). */
async function memberMessage(em: Em, a: Caller, messageId: string) {
  fromPublicId("message", messageId);
  const m = await em.findOne(MessageRow, { id: messageId as never });
  const members = m ? await em.find(MemberRow, { threadId: m.threadId as never }) : [];
  // G-1: a stored athlete login under 13 is no member here either (react, edit).
  const me = m ? await myMember(em, a.userID, m.threadId) : null;
  if (!m || !me || !live(m))
    throw coded.notFound("messaging_message_not_found", "message not found");
  if (await em.findOne(HiddenRow, { messageId: m.id as never, userId: a.userID as never }))
    throw coded.notFound("messaging_message_not_found", "message not found");
  return { m, me, members };
}

/**
 * Adds (`on: true`) or removes the caller's reaction; a repeat is a no-op. `emoji: ":crest:"` is
 * the academy's crest (ACA-1840): added only while `comms.crestReaction` is on and the academy has
 * a crest (`crest-reaction.ts`); taking it back always works.
 */
export const reactToMessage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/messages/:messageId/reactions",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    messageId: string;
    emoji: string;
    on: boolean;
  }): Promise<{ reactions: ReactionSummary[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      if (isCrestReaction(req.emoji)) {
        if (req.on) await requireMessagingCrestAdd(a.tenantID);
      } else {
        const why = validateReaction(req.emoji);
        if (why) throw coded.invalidArgument("messaging_api_invalid_input", why);
      }
      const emoji = req.emoji.trim();
      let event: { threadId: string; recipients: string[] } | null = null;
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "reactToMessage",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const { m, members } = await memberMessage(em, a, req.messageId);
            const mine = await em.find(ReactionRow, {
              messageId: m.id as never,
              userId: a.userID as never,
            });
            const existing = mine.find((r) => r.emoji === emoji);
            if (req.on && !existing) {
              if (mine.length >= MAX_REACTIONS_PER_MEMBER)
                throw coded.failedPrecondition(
                  "messaging_up",
                  `Up to ${MAX_REACTIONS_PER_MEMBER} reactions on one message`,
                );
              em.create(ReactionRow, {
                messageId: m.id as never,
                userId: a.userID as never,
                emoji,
                tenantId: a.tenantID as never,
                at: new Date(),
              });
            } else if (!req.on && existing) em.remove(existing);
            await em.flush();
            event = { threadId: m.threadId, recipients: await reachedMembers(members) };
            const all = await em.find(ReactionRow, { messageId: m.id as never });
            const names = new Map(members.map((x) => [x.userId as string, x.name]));
            return {
              reactions: summarizeReactions(
                all,
                a.userID,
                (id) => names.get(id) ?? "Former member",
              ),
            };
          }),
      );
      if (event) await announceUpdate(a.tenantID, req.messageId, event);
      return out;
    }),
);

/**
 * The sender rewrites their message inside the academy's edit window. Nothing is overwritten:
 * the original stays on the message and each edit is a new revision (safeguarding evidence).
 */
export const editMessage = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/messages/:messageId" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    messageId: string;
    body: string;
  }): Promise<MessageWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      const window = await editWindowMinutes(a.tenantID);
      let event: { threadId: string; recipients: string[] } | null = null;
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "editMessage",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const { m, members } = await memberMessage(em, a, req.messageId);
            const why = checkCanEdit(m, a.userID, new Date(), window);
            if (why) throw coded.failedPrecondition("messaging_api_not_allowed_now", why);
            const invalid = validateMessage(req.body, m.attachments.map(attachmentDraft));
            if (invalid) throw coded.invalidArgument("messaging_api_invalid_input", invalid);
            em.create(EditRow, {
              id: randomUUID(),
              messageId: m.id as never,
              tenantId: a.tenantID as never,
              body: req.body.trim(),
              editedAt: new Date(),
              retainUntil: m.retainUntil,
            });
            // Ids and a length only: the message store is the evidence, never the audit chain.
            await recordAudit(a, a.tenantID, {
              action: "message.edited",
              scopePath: a.grantedPaths[0] ?? "",
              target: {
                type: "message",
                id: m.id,
                label: null,
                parent: { type: "message_thread", id: m.threadId },
              },
              changes: [{ field: "length", after: req.body.trim().length, class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            event = { threadId: m.threadId, recipients: await reachedMembers(members) };
            const t = await em.findOneOrFail(ThreadRow, { id: m.threadId as never });
            const d = await detail(em, v, t, false, true);
            return d.messages.find((x) => x.id === m.id)!;
          }),
      );
      if (event) await announceUpdate(a.tenantID, req.messageId, event);
      // The links may have changed with the text.
      await requestUnfurl(a.tenantID, out, true);
      return out;
    }),
);

async function announceUpdate(
  tenantId: string,
  messageId: string,
  e: { threadId: string; recipients: string[] },
) {
  await announceThreadEvent(tenantId, {
    kind: "update",
    threadId: e.threadId,
    messageId,
    recipientUserIds: e.recipients,
    at: new Date().toISOString(),
  });
}

/** Pin or archive a thread in the caller's own list; a repeat is a no-op. */
function threadFlag(field: "pinnedAt" | "archivedAt", op: string) {
  return async (req: { idempotencyKey: string; threadId: string; on: boolean }) =>
    guard(async () => {
      const a = await gatedCaller();
      fromPublicId("thread", req.threadId);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const me = await myMember(em, a.userID, req.threadId);
            if (!me)
              throw coded.notFound("messaging_conversation_not_found", "conversation not found");
            if (req.on !== !!me[field]) me[field] = req.on ? new Date() : null;
            await em.flush();
            return { on: !!me[field] };
          }),
      );
    });
}

export const pinThread = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/messages/threads/:threadId/pin",
  },
  (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    threadId: string;
    on: boolean;
  }): Promise<{ on: boolean }> => threadFlag("pinnedAt", "pinThread")(req),
);

/**
 * Archived threads leave the inbox (still searchable, still notified unless muted). A new message
 * in the thread brings it back for every member who archived it (`unarchiveForNewMessage`).
 */
export const archiveThread = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/messages/threads/:threadId/archive",
  },
  (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    threadId: string;
    on: boolean;
  }): Promise<{ on: boolean }> => threadFlag("archivedAt", "archiveThread")(req),
);

// --- search --------------------------------------------------------------------------------------------

export interface MessageSearchResult {
  messageId: string;
  threadId: string;
  subject: string;
  senderName: string;
  snippet: string;
  sentAt: string;
}

export interface MessageSearchResponse {
  items: MessageSearchResult[];
  nextCursor: string | null;
}

/** Full-text search across messages in threads the caller belongs to. */
export const searchMessages = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/messages/search" },
  async (q: {
    /** Search query (2–80 chars). */
    q: Query<string>;
    /** Max results (default 20, max 50). */
    limit?: Query<number>;
    /** Opaque cursor from a previous page. */
    cursor?: Query<string>;
  }): Promise<MessageSearchResponse> =>
    guard(async () => {
      const a = await gatedCaller();
      const trimmed = q.q.trim();
      if (trimmed.length < 2 || trimmed.length > 80)
        throw coded.invalidArgument(
          "messaging_query_must_be_2_80_characters",
          "Query must be 2–80 characters",
        );
      const limit = Math.min(Math.max(q.limit ?? 20, 1), 50);
      let cursorSentAt: string | null = null;
      let cursorId: string | null = null;
      if (q.cursor) {
        const parts = q.cursor.split("|");
        if (parts.length !== 2)
          throw coded.invalidArgument("messaging_invalid_cursor", "Invalid cursor");
        cursorSentAt = parts[0]!;
        cursorId = parts[1]!;
        if (!/^\d{4}-\d{2}-\d{2}T/.test(cursorSentAt) || !cursorId.startsWith("msg_"))
          throw coded.invalidArgument("messaging_invalid_cursor", "Invalid cursor");
        fromPublicId("message", cursorId);
      }
      return withTenant(await getOrm(), a, async (em) => {
        // Load the caller's thread ids (member threads only; DSL oversight scope is NOT searchable)
        const memberThreads = await myMembers(em, a.userID);
        const threadIds = memberThreads.map((m) => m.threadId);
        if (threadIds.length === 0) return { items: [], nextCursor: null };
        const threadUuids = `{${threadIds.map((id) => fromPublicId("thread", id as string)).join(",")}}`;
        // MikroORM raw SQL takes `?` placeholders, in order of appearance.
        const params: unknown[] = [trimmed, threadUuids, trimmed, fromPublicId("user", a.userID)];
        let after = "";
        if (cursorSentAt && cursorId) {
          after = "AND (m.sent_at, m.id) < (?::timestamptz, ?::uuid)";
          params.push(cursorSentAt, fromPublicId("message", cursorId));
        }
        params.push(limit + 1);
        const rows = await em.execute<
          {
            message_id: string;
            thread_id: string;
            subject: string;
            sender_name: string;
            snippet: string;
            sent_at: Date;
          }[]
        >(
          `SELECT m.id::text AS message_id, m.thread_id::text AS thread_id, t.subject, m.sender_name,
                  ts_headline('simple', m.body, websearch_to_tsquery('simple', ?), 'StartSel=, StopSel=, MaxWords=14, MinWords=6') AS snippet,
                  m.sent_at
             FROM messages m
             JOIN threads t ON t.id = m.thread_id
            WHERE m.thread_id = ANY(?::uuid[])
              AND to_tsvector('simple', m.body) @@ websearch_to_tsquery('simple', ?)
              AND m.retain_until > now()
              AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?::uuid)
              ${after}
            ORDER BY m.sent_at DESC, m.id DESC
            LIMIT ?::int`,
          params,
        );
        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        const items: MessageSearchResult[] = page.map((row) => ({
          messageId: toPublicId("message", row.message_id),
          threadId: toPublicId("thread", row.thread_id),
          subject: row.subject,
          senderName: row.sender_name,
          snippet: row.snippet.length > 90 ? `${row.snippet.slice(0, 89)}…` : row.snippet,
          sentAt: new Date(row.sent_at).toISOString(),
        }));
        const nextCursor =
          hasMore && page.length > 0
            ? `${new Date(page[page.length - 1]!.sent_at).toISOString()}|${items[items.length - 1]!.messageId}`
            : null;
        return { items, nextCursor };
      });
    }),
);

// --- retention purge -----------------------------------------------------------------------------------

/**
 * One tenant: delete messages past retention (7y minors / 2y adults), the held inbound replies past
 * theirs (ACA-2889), then empty threads.
 */
export async function purgeTenant(
  tenantId: string,
): Promise<{ messages: number; threads: number }> {
  const r = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const tenantUuid = fromPublicId("tenant", tenantId);
    // Link preview images go with their message (they are `link_preview` files it owns).
    const withImages = await em.execute<{ message_id: string }[]>(
      `SELECT DISTINCT l.message_id::text AS message_id
         FROM message_links l JOIN messages m ON m.id = l.message_id
        WHERE m.tenant_id = ?::uuid AND m.retain_until <= now() AND l.image_file_id IS NOT NULL`,
      [tenantUuid],
    );
    const [{ n: messages } = { n: 0 }] = await em.execute<{ n: number }[]>(
      `WITH gone AS (DELETE FROM messages WHERE tenant_id = ?::uuid AND retain_until <= now() RETURNING id)
       , h AS (DELETE FROM message_hidden WHERE message_id IN (SELECT id FROM gone))
       , r AS (DELETE FROM message_reports WHERE message_id IN (SELECT id FROM gone))
       , e AS (DELETE FROM message_edits WHERE message_id IN (SELECT id FROM gone))
       , x AS (DELETE FROM message_reactions WHERE message_id IN (SELECT id FROM gone))
       , rd AS (DELETE FROM message_reads WHERE message_id IN (SELECT id FROM gone))
       , l AS (DELETE FROM message_links WHERE message_id IN (SELECT id FROM gone))
       SELECT count(*)::int AS n FROM gone`,
      [tenantUuid],
    );
    // Held inbound replies (ACA-2889) keep the class of the message they become: past their
    // retention the row goes too (a reply still held, or the provider id of one replayed).
    await em.execute(
      `DELETE FROM inbound_dead_letters WHERE tenant_id = ?::uuid AND retain_until <= now()`,
      [tenantUuid],
    );
    const [{ n: threads } = { n: 0 }] = await em.execute<{ n: number }[]>(
      `WITH gone AS (DELETE FROM threads t WHERE t.tenant_id = ?::uuid AND t.retain_until <= now()
                     AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.thread_id = t.id) RETURNING id)
       , mem AS (DELETE FROM thread_members WHERE thread_id IN (SELECT id FROM gone))
       SELECT count(*)::int AS n FROM gone`,
      [tenantUuid],
    );
    return {
      messages,
      threads,
      linkImages: withImages.map((x) => toPublicId("message", x.message_id)),
    };
  });
  const as = { authData: authAs({ tenantID: tenantId, name: "Message retention" }) };
  for (const messageId of r.linkImages)
    await files.removeOwnedFiles({ ownerId: messageId, purpose: "link_preview" }, as).catch((e) =>
      warn("messaging: link preview image not removed", {
        tenant: tenantId,
        error: e instanceof Error ? e.message : String(e),
      }),
    );
  if (r.messages)
    await recordSystemAudit(tenantId, "Message retention", {
      action: "message.purged",
      scopePath: "",
      target: { type: "message", id: "retention", label: `${r.messages} messages` },
      changes: [{ field: "count", after: r.messages, class: "internal" }],
      dedupeKey: `message.purged:${tenantId}:${new Date().toISOString().slice(0, 10)}`,
    });
  return { messages: r.messages, threads: r.threads };
}

export const purgeDaily = api(
  { expose: false, method: "POST", path: "/internal/messaging/retention/daily" },
  async (): Promise<{ tenants: number; messages: number }> =>
    // The Better Stack heartbeat pings after a run that finished (cron-heartbeats.ts, ACA-2933).
    afterMessagingRetention(async () => {
      const orm = await getOrm();
      // guard-queries: global known_tenants lists every tenant for the cron
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
      const out = { tenants: 0, messages: 0 };
      for (const row of rows) {
        const tenantId = toPublicId("tenant", row.tenant_id);
        try {
          out.messages += (await purgeTenant(tenantId)).messages;
          out.tenants++;
        } catch (e) {
          error("message retention failed for a tenant", {
            tenant: tenantId,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      }
      return out;
    }),
);

/**
 * Internal (the weekly digests, spec 057 V.42 G2 / C10): how many unread messages each member
 * has in one academy — counts only, never a subject, body or sender. Same rule as `unreadIn`:
 * not their own, not hidden for them, after their read mark; archived threads don't count.
 */
export const unreadCountsInternal = api(
  { expose: false, method: "POST", path: "/internal/messaging/unread-counts" },
  async (req: { tenantId: string }): Promise<{ counts: { userId: string; unread: number }[] }> =>
    guard(async () => {
      const tenant = fromPublicId("tenant", req.tenantId);
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        // G-1: a stored athlete login under 13 counts nothing (asked as the academy).
        const minors = await em.find(MemberRow, { kind: "athlete", minor: true });
        const lapsed = await lapsedLogins(
          minors.map((m) => m.userId as string),
          asAcademy(req.tenantId),
        );
        return em.execute<{ user_id: string; n: number }[]>(
          `SELECT tm.user_id::text AS user_id, count(*)::int AS n
             FROM thread_members tm
             JOIN messages m ON m.thread_id = tm.thread_id AND m.tenant_id = tm.tenant_id
            WHERE tm.tenant_id = ? AND tm.archived_at IS NULL
              AND m.sender_user_id <> tm.user_id
              AND (tm.last_read_at IS NULL OR m.sent_at > tm.last_read_at)
              AND NOT (tm.kind = 'athlete' AND tm.user_id = ANY(?::uuid[]))
              AND NOT EXISTS (SELECT 1 FROM message_hidden h
                               WHERE h.message_id = m.id AND h.user_id = tm.user_id)
            GROUP BY tm.user_id`,
          [tenant, `{${[...lapsed].map((u) => fromPublicId("user", u)).join(",")}}`],
        );
      });
      return {
        counts: rows.map((r) => ({ userId: toPublicId("user", r.user_id), unread: r.n })),
      };
    }),
);
