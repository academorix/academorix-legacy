/**
 * The fixture adapter's Messaging module (M10): threads between staff and guardians /
 * adult athletes under the safeguarding rules in `@academorix/domain` (guardian copied on
 * every staff ↔ minor thread, no family ↔ family threads, staff can't delete, retention),
 * team broadcasts with private replies, read receipts, attachments as file slots, quiet
 * hours through the notifications module, and "Report this message" → a safeguarding
 * concern through safety's own `raiseConcern` (late-bound client).
 */
import {
  ageOn,
  broadcastRecipients,
  checkCanHide,
  checkCanPost,
  isMember,
  isRetained,
  messageIntents,
  messageRetainUntil,
  orderGuardians,
  planDirectThread,
  readReceipts,
  receiptSummary,
  reportConcernSummary,
  unreadIn,
  validateMessage,
  validateReport,
  validateSubject,
  visibleTo,
  type FileDraft,
  type Id,
  type Iso,
  type Message,
  type MessageThread,
  type NotificationIntent,
  type ParticipantKind,
  type StoredFile,
  type Team,
  type ThreadCandidate,
  type ThreadMember,
  type User,
} from "@academorix/domain";
import { roleCan } from "@academorix/iam";

import type { AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type {
  BroadcastTarget,
  MessageContact,
  MessageInbox,
  MessageView,
  MessagingApi,
  ThreadDetail,
  ThreadMemberView,
  ThreadSummary,
} from "../messaging";
import type { RecordAudit } from "./audit";
import { DSL_USER_IDS } from "./safety";
import type { World } from "./world";

export interface MessagingModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  /** The notification module's `emit` (quiet hours / digest apply there). */
  emit?: (intent: NotificationIntent) => unknown;
  userName: (id: string) => string;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  rosterIds: (teamId: string) => string[];
  /** Late-bound: reports go through safety's own `raiseConcern` (its rules and DSL routing). */
  client: () => AcademorixClient;
}

type Methods = Pick<MessagingApi, keyof MessagingApi>;

export function messagingModule(ctx: MessagingModuleContext) {
  const { world, now, currentUser, run, idempotent } = ctx;
  const audit: RecordAudit = ctx.recordAudit ?? ((() => ({})) as unknown as RecordAudit);
  const outbox: NotificationIntent[] = [];
  const send = (xs: readonly NotificationIntent[]) => {
    for (const i of xs) {
      outbox.push(i);
      ctx.emit?.(i);
    }
  };

  // --- state ------------------------------------------------------------------------------
  const threads: MessageThread[] = [];
  const messages: Message[] = [];
  const marks = new Map<string, Record<string, Iso>>();
  const files: StoredFile[] = [];
  let seq = 0;
  const nid = <K extends "thread" | "message" | "file">(prefix: "thr" | "msg" | "fil") =>
    `${prefix}_${(++seq).toString(36).padStart(4, "0")}` as Id<K>;
  const nowIso = () => now().toISOString();

  // --- people -----------------------------------------------------------------------------
  const userOr404 = (id: string) => {
    const u = world.users.find((x) => x.id === id);
    if (!u) throw new ApiError("not_found", "Person not found");
    return u;
  };
  const consoleRole = (u: Pick<User, "id">) => world.consoleRoles.get(u.id) ?? null;
  const staffOf = (u: Pick<User, "id">) => world.staff.find((s) => s.userId === u.id) ?? null;
  const isStaff = (u: Pick<User, "id">) => !!staffOf(u) || !!consoleRole(u);
  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Athlete";
  };
  const firstName = (id: string) => world.athletes.find((x) => x.id === id)?.firstName ?? "Athlete";
  const ageOf = (athleteId: string) => {
    const a = world.athletes.find((x) => x.id === athleteId);
    return a ? ageOn(a.dateOfBirth, now()) : 99;
  };
  const athleteUserId = (athleteId: string) =>
    [...world.athleteLogins].find(([, a]) => a === athleteId)?.[0] ?? null;
  const guardianIds = (athleteId: string) =>
    orderGuardians(world.guardians.filter((g) => g.athleteId === athleteId)).map((g) => g.userId);
  const teamOf = (id: string): Team | undefined => world.teams.find((t) => t.id === id);
  const teamsOfAthlete = (athleteId: string) =>
    world.enrollments
      .filter((e) => e.athleteId === athleteId && e.endedOn === null)
      .map((e) => e.teamId);
  const coachesOfAthlete = (athleteId: string) => {
    const teams = new Set(teamsOfAthlete(athleteId));
    return world.assignments
      .filter((a) => teams.has(a.teamId) && a.endedOn === null)
      .map((a) => ({ a, s: world.staff.find((s) => s.id === a.staffId) }))
      .filter((x): x is { a: typeof x.a; s: NonNullable<typeof x.s> } => !!x.s);
  };
  /** Console staff families may write to ("the academy office"). */
  const officeUserIds = () =>
    [...world.consoleRoles]
      .filter(([, r]) => r === "owner" || r === "front_desk")
      .map(([id]) => id as Id<"user">);

  const canSend = (u: User) =>
    roleCan(consoleRole(u), "messages.send") || ctx.coachedTeamIds(u).size > 0;
  const canReply = (u: User) => ctx.childIds(u).size > 0 || !!ctx.selfAthleteId(u);
  const canOversee = (u: User) =>
    roleCan(consoleRole(u), "messages.oversee") || DSL_USER_IDS.includes(u.id);
  const broadcastTeams = (u: User): Team[] => {
    if (roleCan(consoleRole(u), "messages.broadcast"))
      return world.teams.filter((t) => t.status === "active");
    const s = staffOf(u);
    if (!s) return [];
    const head = new Set(
      world.assignments
        .filter((a) => a.staffId === s.id && a.endedOn === null && a.role === "head_coach")
        .map((a) => a.teamId),
    );
    return world.teams.filter((t) => head.has(t.id) && t.status === "active");
  };

  // --- contacts ---------------------------------------------------------------------------
  function contactsFor(u: User): MessageContact[] {
    const out = new Map<string, MessageContact>();
    const add = (c: MessageContact) => {
      if (c.userId === u.id) return;
      const prev = out.get(c.userId);
      if (prev)
        out.set(c.userId, {
          ...prev,
          athleteIds: [...new Set([...prev.athleteIds, ...c.athleteIds])],
        });
      else out.set(c.userId, c);
    };
    const familyOf = (athleteId: Id<"athlete">) => {
      for (const g of guardianIds(athleteId))
        add({
          userId: g,
          name: ctx.userName(g),
          kind: "guardian",
          detail: `${firstName(athleteId)}'s guardian`,
          athleteIds: [athleteId],
          minor: false,
        });
      const login = athleteUserId(athleteId);
      if (login) {
        const age = ageOf(athleteId);
        add({
          userId: login as Id<"user">,
          name: athleteName(athleteId),
          kind: "athlete",
          detail: age < 18 ? `Athlete, ${age} — a guardian is copied` : `Athlete, ${age}`,
          athleteIds: [athleteId],
          minor: age < 18,
        });
      }
    };
    // Staff: families of the athletes they coach (console staff with messages.send: everyone).
    if (roleCan(consoleRole(u), "messages.send"))
      for (const a of world.athletes.filter((x) => x.status !== "archived")) familyOf(a.id);
    else
      for (const teamId of ctx.coachedTeamIds(u))
        for (const id of ctx.rosterIds(teamId)) familyOf(id as Id<"athlete">);
    // Families / athletes: their children's coaches and the academy office.
    const own = [...ctx.childIds(u), ...(ctx.selfAthleteId(u) ? [ctx.selfAthleteId(u)!] : [])];
    for (const athleteId of own) {
      for (const { a, s } of coachesOfAthlete(athleteId))
        add({
          userId: s.userId,
          name: s.displayName,
          kind: "staff",
          detail: `${a.role === "head_coach" ? "Head coach" : "Coach"} · ${teamOf(a.teamId)?.name ?? "Team"}`,
          athleteIds: [athleteId as Id<"athlete">],
          minor: false,
        });
      for (const id of officeUserIds())
        add({
          userId: id,
          name: ctx.userName(id),
          kind: "staff",
          detail: "Academy office",
          athleteIds: [athleteId as Id<"athlete">],
          minor: false,
        });
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  const candidateOf = (c: MessageContact): ThreadCandidate => {
    if (c.kind !== "athlete") return { userId: c.userId, kind: c.kind, name: c.name };
    const athleteId = c.athleteIds[0]!;
    return {
      userId: c.userId,
      kind: "athlete",
      name: c.name,
      age: ageOf(athleteId),
      guardianUserIds: guardianIds(athleteId),
    };
  };
  const selfCandidate = (u: User, aboutIds: readonly string[]): ThreadCandidate => {
    const self = ctx.selfAthleteId(u);
    if (self)
      return {
        userId: u.id,
        kind: "athlete",
        name: ctx.userName(u.id),
        age: ageOf(self),
        guardianUserIds: guardianIds(self),
      };
    const kids = ctx.childIds(u);
    const aboutOwnChild = aboutIds.length > 0 && aboutIds.every((id) => kids.has(id));
    return {
      userId: u.id,
      kind: isStaff(u) && !aboutOwnChild ? "staff" : "guardian",
      name: ctx.userName(u.id),
    };
  };

  // --- views ------------------------------------------------------------------------------
  const memberDetail = (m: ThreadMember, t: MessageThread): string => {
    if (m.kind === "guardian") {
      const kids = t.athleteIds.filter((a) => guardianIds(a).includes(m.userId));
      return kids.length ? `${kids.map(firstName).join(" & ")}'s guardian` : "Guardian";
    }
    if (m.kind === "athlete") return m.minor ? "Athlete (under 18)" : "Athlete";
    const s = staffOf({ id: m.userId });
    if (s) return s.title === "head_coach" ? "Head coach" : "Coach";
    return "Academy office";
  };
  const memberView = (m: ThreadMember, t: MessageThread): ThreadMemberView => ({
    userId: m.userId,
    name: m.name,
    kind: m.kind,
    copied: m.addedBy === "system",
    detail: memberDetail(m, t),
  });
  const liveMessages = (threadId: string) =>
    messages.filter((m) => m.threadId === threadId && isRetained(m, now()));
  const kindIn = (t: MessageThread, userId: string): ParticipantKind =>
    t.members.find((m) => m.userId === userId)?.kind ?? "staff";

  function summary(t: MessageThread, u: User, oversight = false): ThreadSummary {
    const msgs = liveMessages(t.id).filter((m) => oversight || visibleTo(m, u.id));
    const last = msgs[msgs.length - 1];
    const member = isMember(t, u.id);
    const blocked = member
      ? checkCanPost(t, u.id)
      : "You're reading this through safeguarding oversight";
    return {
      id: t.id,
      kind: t.kind,
      subject: t.subject,
      audience: t.audience,
      members: t.members.map((m) => memberView(m, t)),
      athletes: t.athleteIds.map((id) => ({ id, name: athleteName(id) })),
      lastMessage: last
        ? {
            preview: last.body.trim()
              ? last.body.trim().slice(0, 120)
              : `${last.attachments.length} attachment${last.attachments.length === 1 ? "" : "s"}`,
            senderName: ctx.userName(last.senderUserId),
            sentAt: last.sentAt,
          }
        : null,
      unread: member ? unreadIn(msgs, u.id, marks.get(t.id)?.[u.id]) : 0,
      involvesMinor: t.involvesMinor,
      postBlocked: blocked,
      canReplyPrivately:
        member && t.kind === "broadcast" && !t.repliesAllowed && t.createdBy !== u.id,
      replyToThreadId: t.replyToThreadId,
      retainUntil: t.retainUntil,
      oversight: oversight && !member,
    };
  }

  function messageView(m: Message, t: MessageThread, u: User, oversight = false): MessageView {
    const mine = m.senderUserId === u.id;
    const receipts = mine ? readReceipts(t, m, marks.get(t.id) ?? {}) : [];
    const member = isMember(t, u.id);
    return {
      id: m.id,
      threadId: m.threadId,
      sender: { userId: m.senderUserId, name: ctx.userName(m.senderUserId), kind: m.senderKind },
      mine,
      body: m.body,
      attachments: m.attachments,
      sentAt: m.sentAt,
      receipts,
      receiptSummary: mine ? receiptSummary(receipts) : null,
      canHide: member && !mine && checkCanHide(kindIn(t, u.id)) === null,
      canReport: member && !mine,
      reportedByMe: m.reports.some((r) => r.userId === u.id),
      reportCount: oversight ? m.reports.length : 0,
    };
  }

  function detail(t: MessageThread, u: User, oversight = false): ThreadDetail {
    const copied = t.members.filter((m) => m.addedBy === "system").map((m) => m.name);
    return {
      ...summary(t, u, oversight),
      messages: liveMessages(t.id)
        .filter((m) => oversight || visibleTo(m, u.id))
        .map((m) => messageView(m, t, u, oversight)),
      notice: copied.length
        ? `${copied.join(" and ")} ${copied.length === 1 ? "is" : "are"} copied — a guardian is always included when staff message an athlete under 18.`
        : t.kind === "broadcast"
          ? "Sent to guardians and adult athletes. Replies go privately to the sender."
          : null,
    };
  }

  // --- writes -----------------------------------------------------------------------------
  const storeFiles = (drafts: readonly FileDraft[], by: Id<"user">): StoredFile[] =>
    drafts.map((f) => {
      const stored: StoredFile = {
        id: nid<"file">("fil"),
        name: f.name.trim(),
        mime: f.mime,
        sizeBytes: f.sizeBytes,
        sha256: f.sha256 ?? null,
        storage: "local",
        url: f.url ?? null,
        uploadedBy: by,
        uploadedAt: nowIso(),
      };
      files.push(stored);
      return stored;
    });

  function post(
    t: MessageThread,
    sender: Pick<User, "id">,
    body: string,
    attachments: readonly FileDraft[],
    at: Iso = nowIso(),
    key: string | null = null,
  ): Message {
    const why = validateMessage(body, attachments);
    if (why) throw new ApiError("invalid_argument", why);
    const m: Message = {
      id: nid<"message">("msg"),
      threadId: t.id,
      senderUserId: sender.id,
      senderKind: kindIn(t, sender.id),
      body: body.trim(),
      attachments: storeFiles(attachments, sender.id),
      sentAt: at,
      hiddenFor: [],
      reports: [],
      retainUntil: messageRetainUntil(at, t.involvesMinor),
    };
    messages.push(m);
    t.lastMessageAt = at;
    const mk = marks.get(t.id) ?? {};
    mk[sender.id] = at; // the sender has read up to their own message
    marks.set(t.id, mk);
    send(messageIntents({ thread: t, message: m, senderName: ctx.userName(sender.id) }));
    // Content is not copied into the audit chain: the message store is the evidence.
    audit({
      action: "message.sent",
      target: {
        type: "message",
        id: m.id,
        label: null,
        parent: { type: "message_thread", id: t.id },
      },
      after: { threadId: t.id, attachments: m.attachments.length, length: m.body.length },
      idempotencyKey: key,
    });
    return m;
  }

  function createThread(input: {
    creator: Pick<User, "id">;
    kind: MessageThread["kind"];
    subject: string;
    members: ThreadMember[];
    athleteIds: readonly Id<"athlete">[];
    audience: MessageThread["audience"];
    replyToThreadId?: Id<"thread"> | null;
    at?: Iso;
    key?: string | null;
  }): MessageThread {
    const at = input.at ?? nowIso();
    const involvesMinor =
      input.members.some((m) => m.minor) || input.athleteIds.some((a) => ageOf(a) < 18);
    const t: MessageThread = {
      id: nid<"thread">("thr"),
      kind: input.kind,
      subject: input.subject.trim(),
      members: input.members,
      athleteIds: input.athleteIds,
      audience: input.audience,
      repliesAllowed: input.kind === "direct",
      replyToThreadId: input.replyToThreadId ?? null,
      involvesMinor,
      createdBy: input.creator.id,
      createdAt: at,
      lastMessageAt: at,
      retainUntil: messageRetainUntil(at, involvesMinor),
    };
    threads.push(t);
    audit({
      action: "message_thread.created",
      target: {
        type: "message_thread",
        id: t.id,
        label: t.kind === "broadcast" ? (t.audience?.label ?? "Broadcast") : null,
        ...(t.athleteIds.length === 1 ? { athleteId: t.athleteIds[0] } : {}),
      },
      after: {
        kind: t.kind,
        members: t.members.length,
        copiedGuardians: t.members.filter((m) => m.addedBy === "system").length,
        involvesMinor: t.involvesMinor,
      },
      idempotencyKey: input.key ?? null,
    });
    return t;
  }

  function planFor(u: User, userIds: readonly string[], aboutId?: string | null) {
    if (!canSend(u) && !canReply(u))
      throw new ApiError("permission_denied", "Your role can't send messages");
    if (userIds.length === 0) throw new ApiError("invalid_argument", "Choose who to message");
    const contacts = contactsFor(u);
    const chosen = userIds.map((id) => {
      const c = contacts.find((x) => x.userId === id);
      // Someone outside your contacts is indistinguishable from someone who doesn't exist.
      if (!c) throw new ApiError("not_found", "Person not found");
      return c;
    });
    const shared = chosen.flatMap((c) => c.athleteIds);
    const own = [...ctx.childIds(u), ...(ctx.selfAthleteId(u) ? [ctx.selfAthleteId(u)!] : [])];
    let about: Id<"athlete">[];
    if (aboutId) {
      if (!shared.includes(aboutId as Id<"athlete">) && !own.includes(aboutId))
        throw new ApiError("invalid_argument", "The thread must be about an athlete you share");
      about = [aboutId as Id<"athlete">];
    } else {
      const common = shared.filter((a) => chosen.every((c) => c.athleteIds.includes(a)));
      about = [...new Set(common.length ? common.slice(0, 1) : shared.slice(0, 1))];
    }
    const names = Object.fromEntries(
      about.flatMap((a) => guardianIds(a)).map((g) => [g, ctx.userName(g)]),
    );
    const plan = planDirectThread(selfCandidate(u, about), chosen.map(candidateOf), names);
    return { plan, about };
  }

  // --- seed -------------------------------------------------------------------------------
  {
    const t0 = now().getTime();
    const ago = (minutes: number) => new Date(t0 - minutes * 60_000).toISOString();
    const member = (
      id: string,
      kind: ParticipantKind,
      addedBy: ThreadMember["addedBy"] = "creator",
      minor = false,
    ): ThreadMember => ({
      userId: id as Id<"user">,
      kind,
      name: ctx.userName(id),
      addedBy,
      minor,
    });
    const coachUser = (userId: string) => world.users.find((x) => x.id === userId);
    const omar = coachUser("usr_omar");
    const omarStaff = omar ? staffOf(omar) : null;
    const omarTeams = omarStaff
      ? world.assignments.filter((a) => a.staffId === omarStaff.id && a.endedOn === null)
      : [];
    const headTeam = omarTeams.find((a) => a.role === "head_coach")?.teamId ?? omarTeams[0]?.teamId;
    // 1. Omar ↔ Sara about her son on his team.
    const saraKid = headTeam
      ? ctx.rosterIds(headTeam).find((id) => guardianIds(id).includes("usr_sara" as Id<"user">))
      : undefined;
    if (omar && saraKid) {
      const t = createThread({
        creator: omar,
        kind: "direct",
        subject: `${firstName(saraKid)} — Saturday's match`,
        members: [member("usr_omar", "staff"), member("usr_sara", "guardian")],
        athleteIds: [saraKid as Id<"athlete">],
        audience: null,
        at: ago(26 * 60),
      });
      post(
        t,
        { id: "usr_omar" as Id<"user"> },
        `Hi Sara — ${firstName(saraKid)} is in the starting squad on Saturday. Kick-off 9:30, please arrive by 9:00 in the white kit.`,
        [],
        ago(26 * 60),
      );
      post(
        t,
        { id: "usr_sara" as Id<"user"> },
        "Great news, thank you! We'll be there at 9.",
        [],
        ago(25 * 60),
      );
      post(
        t,
        { id: "usr_omar" as Id<"user"> },
        "Perfect. Shin pads are compulsory — the referee checks.",
        [],
        ago(40),
      );
    }
    // 2. Lina ↔ Zain (15): Zain's guardian is copied automatically.
    const lina = coachUser("usr_lina");
    const zainAthlete = world.athleteLogins.get("usr_zain");
    if (lina && zainAthlete) {
      const g = guardianIds(zainAthlete)[0];
      const t = createThread({
        creator: lina,
        kind: "direct",
        subject: "Gala entries",
        members: [
          member("usr_lina", "staff"),
          member("usr_zain", "athlete", "creator", ageOf(zainAthlete) < 18),
          ...(g ? [member(g, "guardian", "system")] : []),
        ],
        athleteIds: [zainAthlete as Id<"athlete">],
        audience: null,
        at: ago(3 * 60),
      });
      post(
        t,
        { id: "usr_lina" as Id<"user"> },
        "Zain — I've entered you for the 200m free and the 100m fly at the regional gala. The entry list is attached.",
        [{ name: "Regional gala entries.pdf", mime: "application/pdf", sizeBytes: 184_320 }],
        ago(3 * 60),
      );
      post(
        t,
        { id: "usr_zain" as Id<"user"> },
        "Thanks coach! Can I swim the 400 too?",
        [],
        ago(2 * 60),
      );
    }
    // 3. A team broadcast from Omar.
    const bt = headTeam ? teamOf(headTeam) : undefined;
    if (omar && bt) {
      const roster = ctx.rosterIds(bt.id).map((id) => ({
        athleteUserId: athleteUserId(id),
        age: ageOf(id),
        guardianUserIds: guardianIds(id),
      }));
      const t = createThread({
        creator: omar,
        kind: "broadcast",
        subject: "Kit collection this week",
        members: [
          member("usr_omar", "staff"),
          ...broadcastRecipients(roster)
            .filter((r) => r.userId !== "usr_omar")
            .map((r) => member(r.userId, r.kind)),
        ],
        athleteIds: ctx.rosterIds(bt.id) as Id<"athlete">[],
        audience: { kind: "team", teamId: bt.id, label: bt.name },
        at: ago(5 * 60),
      });
      post(
        t,
        { id: "usr_omar" as Id<"user"> },
        "New training kit is ready to collect from reception, Monday–Thursday 16:00–19:00. Bring the order confirmation.",
        [],
        ago(5 * 60),
      );
    }
    // 4. The office ↔ Khalid.
    const khalidKid = [...world.guardians].find((g) => g.userId === "usr_khalid")?.athleteId;
    if (khalidKid && world.users.some((x) => x.id === "usr_hessa")) {
      const t = createThread({
        creator: { id: "usr_khalid" as Id<"user"> },
        kind: "direct",
        subject: "Changing the payment card",
        members: [member("usr_khalid", "guardian"), member("usr_hessa", "staff")],
        athleteIds: [khalidKid],
        audience: null,
        at: ago(2 * 24 * 60),
      });
      post(
        t,
        { id: "usr_khalid" as Id<"user"> },
        `Hello, I'd like to change the card used for ${firstName(khalidKid)}'s membership. Can I do that in the app?`,
        [],
        ago(2 * 24 * 60),
      );
      post(
        t,
        { id: "usr_hessa" as Id<"user"> },
        "Yes — Payments → Payment methods → Add card, then make it the default. Let me know if it doesn't work.",
        [],
        ago(2 * 24 * 60 - 30),
      );
      marks.set(t.id, { ...marks.get(t.id), usr_khalid: ago(2 * 24 * 60 - 20) });
    }
    outbox.length = 0; // seeding isn't news
  }

  // --- access -----------------------------------------------------------------------------
  const threadOr404 = (id: string) => {
    const t = threads.find((x) => x.id === id);
    if (!t) throw new ApiError("not_found", "Conversation not found");
    return t;
  };
  /** Member, or the DSL's oversight (each oversight read is logged). */
  const readable = (t: MessageThread, u: User): { oversight: boolean } => {
    if (isMember(t, u.id)) return { oversight: false };
    if (canOversee(u)) {
      audit({
        action: "record.viewed",
        target: { type: "message_thread", id: t.id, label: null },
        changes: [],
        reason: "Safeguarding oversight",
      });
      return { oversight: true };
    }
    throw new ApiError("not_found", "Conversation not found");
  };
  const messageOr404 = (id: string) => {
    const m = messages.find((x) => x.id === id);
    if (!m || !isRetained(m, now())) throw new ApiError("not_found", "Message not found");
    return m;
  };

  const methods: Methods = {
    messageInbox: (q = {}) =>
      run(() => {
        const u = currentUser();
        const oversight = q.scope === "oversight";
        if (oversight && !canOversee(u))
          throw new ApiError(
            "permission_denied",
            "Only the safeguarding lead can see every conversation",
          );
        const needle = q.q?.trim().toLowerCase() ?? "";
        let rows = threads
          .filter((t) => (oversight ? true : isMember(t, u.id)))
          .map((t) => summary(t, u, oversight))
          .filter((s) => s.lastMessage !== null);
        if (needle)
          rows = rows.filter(
            (s) =>
              s.subject.toLowerCase().includes(needle) ||
              s.members.some((m) => m.name.toLowerCase().includes(needle)) ||
              s.athletes.some((a) => a.name.toLowerCase().includes(needle)),
          );
        if (q.folder === "unread") rows = rows.filter((s) => s.unread > 0);
        rows.sort((a, b) => b.lastMessage!.sentAt.localeCompare(a.lastMessage!.sentAt));
        const targets: BroadcastTarget[] = broadcastTeams(u).map((t) => ({
          teamId: t.id,
          label: t.name,
          recipients: broadcastRecipients(
            ctx.rosterIds(t.id).map((id) => ({
              athleteUserId: athleteUserId(id),
              age: ageOf(id),
              guardianUserIds: guardianIds(id),
            })),
          ).length,
        }));
        const inbox: MessageInbox = {
          threads: rows,
          unread: rows.reduce((n, r) => n + r.unread, 0),
          canCompose: canSend(u) || canReply(u),
          canBroadcast: targets.length > 0,
          broadcastTargets: targets,
          canOversee: canOversee(u),
        };
        return inbox;
      }),

    messageThread: (id) =>
      run(() => {
        const u = currentUser();
        const t = threadOr404(id);
        const { oversight } = readable(t, u);
        if (!oversight) {
          const mk = marks.get(t.id) ?? {};
          mk[u.id] = nowIso();
          marks.set(t.id, mk);
        }
        return detail(t, u, oversight);
      }),

    messageContacts: (q = {}) =>
      run(() => {
        const u = currentUser();
        if (!canSend(u) && !canReply(u)) return [];
        const needle = q.q?.trim().toLowerCase() ?? "";
        const all = contactsFor(u);
        return needle
          ? all.filter(
              (c) =>
                c.name.toLowerCase().includes(needle) || c.detail.toLowerCase().includes(needle),
            )
          : all;
      }),

    previewThread: ({ userIds }) =>
      run(() => {
        const u = currentUser();
        const { plan, about } = planFor(u, userIds);
        const draft = {
          athleteIds: about,
          members: plan.members,
        } as unknown as MessageThread;
        return {
          ok: plan.ok,
          reason: plan.reason,
          notice: plan.notice,
          members: plan.members.map((m) => memberView(m, draft)),
        };
      }),

    startThread: (input) =>
      idempotent("startThread", input.idempotencyKey, () => {
        const u = currentUser();
        const whySubject = validateSubject(input.subject);
        if (whySubject) throw new ApiError("invalid_argument", whySubject);
        const why = validateMessage(input.body, input.attachments ?? []);
        if (why) throw new ApiError("invalid_argument", why);
        const { plan, about } = planFor(u, input.userIds, input.athleteId ?? null);
        if (!plan.ok) throw new ApiError("failed_precondition", plan.reason ?? "Not allowed");
        const t = createThread({
          creator: u,
          kind: "direct",
          subject: input.subject,
          members: plan.members,
          athleteIds: about,
          audience: null,
          key: input.idempotencyKey,
        });
        post(t, u, input.body, input.attachments ?? [], nowIso(), input.idempotencyKey);
        return detail(t, u);
      }),

    sendBroadcast: (input) =>
      idempotent("sendBroadcast", input.idempotencyKey, () => {
        const u = currentUser();
        const team = broadcastTeams(u).find((t) => t.id === input.teamId);
        if (!team) {
          if (!teamOf(input.teamId)) throw new ApiError("not_found", "Team not found");
          throw new ApiError(
            "permission_denied",
            "Only the team's head coach or an admin can message the whole team",
          );
        }
        const whySubject = validateSubject(input.subject);
        if (whySubject) throw new ApiError("invalid_argument", whySubject);
        const why = validateMessage(input.body, input.attachments ?? []);
        if (why) throw new ApiError("invalid_argument", why);
        const roster = ctx.rosterIds(team.id);
        const recipients = broadcastRecipients(
          roster.map((id) => ({
            athleteUserId: athleteUserId(id),
            age: ageOf(id),
            guardianUserIds: guardianIds(id),
          })),
        ).filter((r) => r.userId !== u.id);
        if (recipients.length === 0)
          throw new ApiError("failed_precondition", "Nobody on this team can receive messages yet");
        const t = createThread({
          creator: u,
          kind: "broadcast",
          subject: input.subject,
          members: [
            {
              userId: u.id,
              kind: "staff",
              name: ctx.userName(u.id),
              addedBy: "creator",
              minor: false,
            },
            ...recipients.map((r): ThreadMember => ({
              userId: r.userId as Id<"user">,
              kind: r.kind,
              name: ctx.userName(r.userId),
              addedBy: "creator",
              minor: false,
            })),
          ],
          athleteIds: roster as Id<"athlete">[],
          audience: { kind: "team", teamId: team.id, label: team.name },
          key: input.idempotencyKey,
        });
        post(t, u, input.body, input.attachments ?? [], nowIso(), input.idempotencyKey);
        return detail(t, u);
      }),

    sendMessage: (input) =>
      idempotent("sendMessage", input.idempotencyKey, () => {
        const u = currentUser();
        const t = threadOr404(input.threadId);
        if (!isMember(t, u.id)) throw new ApiError("not_found", "Conversation not found");
        const blocked = checkCanPost(t, u.id);
        if (blocked) throw new ApiError("failed_precondition", blocked);
        const m = post(t, u, input.body, input.attachments ?? [], nowIso(), input.idempotencyKey);
        return messageView(m, t, u);
      }),

    replyPrivately: (input) =>
      idempotent("replyPrivately", input.idempotencyKey, () => {
        const u = currentUser();
        const b = threadOr404(input.threadId);
        if (!isMember(b, u.id)) throw new ApiError("not_found", "Conversation not found");
        if (b.kind !== "broadcast" || b.createdBy === u.id)
          throw new ApiError("failed_precondition", "Reply in the conversation itself");
        const why = validateMessage(input.body);
        if (why) throw new ApiError("invalid_argument", why);
        // An existing private reply thread is reused.
        const existing = threads.find(
          (t) => t.replyToThreadId === b.id && isMember(t, u.id) && t.createdBy === u.id,
        );
        if (existing) {
          post(existing, u, input.body, [], nowIso(), input.idempotencyKey);
          return detail(existing, u);
        }
        const mine = [...ctx.childIds(u), ...(ctx.selfAthleteId(u) ? [ctx.selfAthleteId(u)!] : [])];
        const about = b.athleteIds.filter((a) => mine.includes(a));
        const sender = userOr404(b.createdBy);
        const self = selfCandidate(u, about);
        const others: ThreadCandidate[] = [
          { userId: sender.id, kind: "staff", name: ctx.userName(sender.id) },
        ];
        const names = Object.fromEntries(
          about.flatMap((a) => guardianIds(a)).map((g) => [g, ctx.userName(g)]),
        );
        const plan = planDirectThread(self, others, names);
        if (!plan.ok) throw new ApiError("failed_precondition", plan.reason ?? "Not allowed");
        const t = createThread({
          creator: u,
          kind: "direct",
          subject: `Re: ${b.subject}`,
          members: plan.members,
          athleteIds: about.length ? about.slice(0, 1) : b.athleteIds.slice(0, 1),
          audience: null,
          replyToThreadId: b.id,
          key: input.idempotencyKey,
        });
        post(t, u, input.body, [], nowIso(), input.idempotencyKey);
        return detail(t, u);
      }),

    markThreadRead: ({ threadId }) =>
      run(() => {
        const u = currentUser();
        const t = threadOr404(threadId);
        if (!isMember(t, u.id)) throw new ApiError("not_found", "Conversation not found");
        const mk = marks.get(t.id) ?? {};
        mk[u.id] = nowIso();
        marks.set(t.id, mk);
        return { unread: 0 };
      }),

    hideMessage: (input) =>
      idempotent("hideMessage", input.idempotencyKey, () => {
        const u = currentUser();
        const m = messageOr404(input.messageId);
        const t = threadOr404(m.threadId);
        if (!isMember(t, u.id)) throw new ApiError("not_found", "Message not found");
        const why = checkCanHide(kindIn(t, u.id));
        if (why) throw new ApiError("permission_denied", why);
        if (!m.hiddenFor.includes(u.id)) {
          m.hiddenFor = [...m.hiddenFor, u.id];
          audit({
            action: "message.hidden",
            target: {
              type: "message",
              id: m.id,
              label: null,
              parent: { type: "message_thread", id: t.id },
            },
            after: { hiddenForCaller: true },
            idempotencyKey: input.idempotencyKey,
          });
        }
        return { hidden: true as const };
      }),

    reportMessage: async (input) => {
      const u = currentUser();
      const m = messageOr404(input.messageId);
      const t = threadOr404(m.threadId);
      if (!isMember(t, u.id)) throw new ApiError("not_found", "Message not found");
      if (m.senderUserId === u.id)
        throw new ApiError("failed_precondition", "You can't report your own message");
      const why = validateReport(input.note);
      if (why) throw new ApiError("invalid_argument", why);
      const mine = [...ctx.childIds(u), ...(ctx.selfAthleteId(u) ? [ctx.selfAthleteId(u)!] : [])];
      const athleteId =
        input.athleteId ?? t.athleteIds.find((a) => mine.includes(a)) ?? t.athleteIds[0];
      if (!athleteId || !t.athleteIds.includes(athleteId))
        throw new ApiError("invalid_argument", "Choose which athlete this is about");
      // Safety's own write (its rules, DSL routing, audit); a derived key makes a retry safe.
      const receipt = await ctx.client().raiseConcern({
        idempotencyKey: `report:${input.idempotencyKey}`,
        athleteId,
        category: "online",
        severity: "high",
        summary: reportConcernSummary({
          reporterNote: input.note,
          senderName: ctx.userName(m.senderUserId),
          sentAt: m.sentAt,
          body: m.body,
        }),
      });
      return idempotent("reportMessage", input.idempotencyKey, () => {
        m.reports = [...m.reports, { userId: u.id, at: nowIso(), concernRef: receipt.reference }];
        audit({
          action: "message.reported",
          target: {
            type: "message",
            id: m.id,
            label: null,
            parent: { type: "message_thread", id: t.id },
          },
          after: { concernRef: receipt.reference },
          idempotencyKey: input.idempotencyKey,
        });
        return {
          concernRef: receipt.reference,
          message: `Thanks — the safeguarding lead (${receipt.routedTo}) has it. Reference ${receipt.reference}.`,
        };
      });
    },
  };

  return {
    methods,
    /** Test hook: every intent this module emitted. */
    intents: () => outbox as readonly NotificationIntent[],
    /** Test hook: raw state. */
    state: { threads, messages },
  };
}

export type MessagingModule = ReturnType<typeof messagingModule>;
