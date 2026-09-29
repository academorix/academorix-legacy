/**
 * The fixture adapter's Notification center: inbox (read / archive / inline actions),
 * preferences, the console's defaults + templates, announcement sends with an audience
 * picker, and the delivery log with retries. Every intent — seeded or emitted by another
 * module through `emit()` — goes through `shouldDeliver()` from `@academorix/domain`, so
 * mutes, quiet hours, digests and mandatory categories behave as the service will.
 */
import {
  CATEGORY_INFO,
  CHANNEL_INFO,
  defaultMatrix,
  defaultPreference,
  describeAudience,
  inFolder,
  isLockedCell,
  isMandatory,
  MANDATORY_CHANNELS,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  notificationIntent,
  parseClock,
  recordDelivery,
  shouldDeliver,
  toNotification,
  type AnnouncementAudience,
  type AnnouncementPersona,
  type DeliveryMode,
  type DeliveryRecord,
  type DeliveryStatus,
  type Id,
  type Notification,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationIntent,
  type Preference,
  type QuietHours,
  type Role,
  type RsvpStatus,
  type User,
} from "@academorix/domain";

import { CONSOLE_ROLES } from "../client";
import { ApiError } from "../errors";
import {
  ANNOUNCE_ROLES,
  type AdminNotificationSettings,
  type AudienceOptions,
  type AudiencePreview,
  type CategoryView,
  type ChannelView,
  type DeliveryLogRow,
  type NotificationCounts,
  type NotificationsApi,
  type NotificationTemplate,
  type PreferencePatch,
  type PreferencesView,
} from "../notifications";
import type { World } from "./world";

export interface NotificationModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  childIds: (u: User) => Set<string>;
  /** Late-bound: the schedule module's RSVP write, so inline "Going" obeys the same rules. */
  respondRsvp: (input: {
    idempotencyKey: string;
    eventId: Id<"event">;
    athleteId: Id<"athlete">;
    status: RsvpStatus;
  }) => Promise<unknown>;
}

interface Stored extends Notification {
  dedupe: string;
}

const PERSONA_LABELS: Record<AnnouncementPersona, { label: string; description: string }> = {
  guardian: { label: "Guardians", description: "Parents and carers of athletes in the audience" },
  athlete: { label: "Athletes", description: "Athletes with their own login" },
  coach: { label: "Coaches", description: "Coaches assigned to the teams" },
  staff: { label: "Staff", description: "Console staff (owner, admin, front desk…)" },
};

const TEMPLATES: readonly Omit<NotificationTemplate, "mandatory" | "sent30d">[] = [
  {
    key: "schedule.session_changed",
    category: "schedule",
    name: "Session changed",
    description: "Time or venue moved",
    channels: ["in_app", "push", "email"],
    emailTemplate: "session-change",
  },
  {
    key: "schedule.session_cancelled",
    category: "schedule",
    name: "Session cancelled",
    description: "A session was called off",
    channels: ["in_app", "push", "email"],
    emailTemplate: "session-change",
  },
  {
    key: "rsvp.rsvp_reminder",
    category: "rsvp",
    name: "RSVP reminder",
    description: "Sent 48h before when no answer",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "attendance.marked_absent",
    category: "attendance",
    name: "Marked absent",
    description: "Child missed a session",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "progress.assessment_published",
    category: "progress",
    name: "Assessment published",
    description: "A coach shared an assessment",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "payments.payment_due",
    category: "payments",
    name: "Payment due",
    description: "3 days before the due date",
    channels: ["in_app", "push", "email"],
    emailTemplate: "payment-due",
  },
  {
    key: "payments.payment_failed",
    category: "payments",
    name: "Payment failed",
    description: "A card charge was declined",
    channels: ["in_app", "push", "email"],
    emailTemplate: "payment-failed",
  },
  {
    key: "payments.payment_received",
    category: "payments",
    name: "Receipt",
    description: "Payment received",
    channels: ["in_app", "email"],
    emailTemplate: null,
  },
  {
    key: "announcements.announcement",
    category: "announcements",
    name: "Announcement",
    description: "Sent from the console",
    channels: ["in_app", "push", "email"],
    emailTemplate: "announcement",
  },
  {
    key: "documents.document_expiring",
    category: "documents",
    name: "Document expiring",
    description: "30, 14 and 7 days before, and on the day",
    channels: ["in_app", "push", "email"],
    emailTemplate: null,
  },
  {
    key: "documents.document_rejected",
    category: "documents",
    name: "Document returned",
    description: "Staff need a new copy",
    channels: ["in_app", "push", "email"],
    emailTemplate: null,
  },
  {
    key: "documents.signature_requested",
    category: "documents",
    name: "Form to sign",
    description: "A waiver or consent form is waiting",
    channels: ["in_app", "push", "email"],
    emailTemplate: null,
  },
  {
    key: "messages.message",
    category: "messages",
    name: "New message",
    description: "A staff member wrote to you",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "safeguarding.pickup_notice",
    category: "safeguarding",
    name: "Pickup notice",
    description: "Who collected the child, and when",
    channels: ["in_app", "push", "email"],
    emailTemplate: "pickup-notice",
  },
  {
    key: "safeguarding.incident_reported",
    category: "safeguarding",
    name: "Incident reported",
    description: "Welfare lead informed of an incident",
    channels: ["in_app", "push", "email"],
    emailTemplate: null,
  },
  {
    key: "account.new_sign_in",
    category: "account",
    name: "New sign-in",
    description: "A new device signed in",
    channels: ["in_app", "push", "email"],
    emailTemplate: null,
  },
  {
    key: "marketing.promotion",
    category: "marketing",
    name: "Camps & offers",
    description: "Only for people who opted in",
    channels: ["in_app", "email"],
    emailTemplate: null,
  },
  {
    key: "digest.daily",
    category: "announcements",
    name: "Daily digest",
    description: "Everything set to digest, once a day",
    channels: ["email", "push"],
    emailTemplate: "digest",
  },
];

const clampLimit = (n: number | undefined) => Math.max(1, Math.min(n ?? 30, 100));

function page<T>(all: readonly T[], cursor: string | undefined, limit: number) {
  const start = cursor ? Number(cursor) || 0 : 0;
  const items = all.slice(start, start + limit);
  return { items, nextCursor: start + limit < all.length ? String(start + limit) : null };
}

function categoryViews(): CategoryView[] {
  return NOTIFICATION_CATEGORIES.map((category) => {
    const info = CATEGORY_INFO[category];
    return {
      category,
      label: info.label,
      description: info.description,
      mandatory: info.mandatory,
      mandatoryReason: info.mandatoryReason ?? null,
      locked: NOTIFICATION_CHANNELS.filter((ch) => isLockedCell(category, ch)),
    };
  });
}

function channelViews(): ChannelView[] {
  return NOTIFICATION_CHANNELS.map((channel) => ({ channel, ...CHANNEL_INFO[channel] }));
}

export function notificationModule(deps: NotificationModuleDeps) {
  const { world, now, currentUser, run, idempotent } = deps;
  const timezone = (world.tenant as { timezone?: string }).timezone || "Asia/Dubai";

  const inbox: Stored[] = [];
  const deliveries: DeliveryRecord[] = [];
  const prefs = new Map<string, Preference>();
  const pushDevices = new Map<string, Set<string>>();
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${(++seq).toString(36).padStart(5, "0")}`;

  // Academy defaults (Settings → Notifications) — new users start from these.
  const defaults = {
    matrix: defaultMatrix(),
    modes: defaultPreference("usr_defaults", timezone).mode,
    quietHours: { enabled: true, start: "22:00", end: "07:00" } as QuietHours,
    digestAt: "18:00",
  };

  const prefsOf = (userId: string): Preference => {
    let p = prefs.get(userId);
    if (!p) {
      p = {
        ...defaultPreference(userId, timezone),
        matrix: structuredClone(defaults.matrix),
        mode: { ...defaults.modes },
        quietHours: { ...defaults.quietHours },
        digestAt: defaults.digestAt,
      };
      prefs.set(userId, p);
    }
    return p;
  };

  const userName = (id: string) => {
    const u = world.users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : "Unknown";
  };
  const roleOf = (u: User): Role | null => world.consoleRoles.get(u.id) ?? null;
  const requireConsole = (u: User) => {
    const r = roleOf(u);
    if (!r || !(CONSOLE_ROLES as readonly string[]).includes(r))
      throw new ApiError("permission_denied", "Academy staff only");
    return r;
  };
  const requireAnnouncer = (u: User) => {
    const r = requireConsole(u);
    if (!(ANNOUNCE_ROLES as readonly string[]).includes(r))
      throw new ApiError(
        "permission_denied",
        "Only owners, admins and branch managers can do this",
      );
  };

  /**
   * Turn an intent into an inbox row + per-channel deliveries. Returns the notification
   * (or null when in-app was skipped, e.g. muted). Idempotent on `dedupeKey`.
   */
  function emit(intent: NotificationIntent, at: Date = now()): Notification | null {
    const dedupe = `${intent.recipientUserId}:${intent.dedupeKey}`;
    const existing = inbox.find((n) => n.dedupe === dedupe);
    if (existing) return existing;
    const plan = shouldDeliver(intent, prefsOf(intent.recipientUserId), at, {
      pushPermitted: true, // fixture: devices assumed registered
    });
    const id = nextId("ntf");
    const inApp = plan.decisions.find((d) => d.channel === "in_app");
    let row: Stored | null = null;
    if (inApp?.action === "send") {
      row = { ...toNotification(intent, id), dedupe };
      inbox.unshift(row);
    }
    for (const d of plan.decisions) {
      if (d.action === "skip") continue;
      deliveries.unshift({
        id: nextId("dlv"),
        notificationId: id,
        recipientUserId: intent.recipientUserId,
        channel: d.channel,
        status: "queued",
        attempts: [{ at: at.toISOString(), status: "queued" }],
        providerRef: null,
        nextRetryAt: d.sendAt ?? null,
        lastError: null,
        createdAt: at.toISOString(),
      });
      // In-app is written straight to the inbox.
      if (d.channel === "in_app") settle(deliveries[0]!, "delivered", at);
    }
    titles.set(id, { title: intent.title, category: intent.category, kind: intent.kind });
    return row;
  }
  const titles = new Map<string, { title: string; category: NotificationCategory; kind: string }>();

  function settle(r: DeliveryRecord, to: DeliveryStatus, at: Date, error?: string) {
    let cur = r;
    if (to === "delivered" && cur.status === "queued")
      cur = recordDelivery(cur, "sent", at, { providerRef: `prov_${r.id}` });
    const opts = {
      ...(error ? { error } : {}),
      ...(to === "sent" ? { providerRef: `prov_${r.id}` } : {}),
    };
    Object.assign(r, recordDelivery(cur, to, at, opts));
  }

  // --- seed -------------------------------------------------------------------------
  const seed = () => {
    const t = now().getTime();
    const ago = (minutes: number) => new Date(t - minutes * 60_000);
    const iso = (d: Date) => d.toISOString();
    const upcoming = world.events
      .filter((e) => e.status === "scheduled" && new Date(e.startsAt).getTime() > t)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

    const seedFor = (userId: string, list: [NotificationIntent, number][]) => {
      for (const [intent, minutesAgo] of list.sort((a, b) => b[1] - a[1]))
        emit(intent, ago(minutesAgo));
      void userId;
    };

    // Guardians
    const guardianIds = [...new Set(world.guardians.map((g) => g.userId))];
    for (const gid of guardianIds) {
      const kids = world.guardians.filter((g) => g.userId === gid).map((g) => g.athleteId);
      const kid = world.athletes.find((a) => a.id === kids[0]);
      if (!kid) continue;
      const teams = new Set(
        world.enrollments
          .filter((e) => kids.includes(e.athleteId) && e.endedOn === null)
          .map((e) => e.teamId),
      );
      const ev = upcoming.find((e) => teams.has(e.teamId));
      const ev2 = upcoming.filter((e) => teams.has(e.teamId))[1];
      const inv = world.invoices.find(
        (i) => i.payerUserId === gid && i.status !== "paid" && i.status !== "void",
      );
      const base = { recipientUserId: gid };
      const list: [NotificationIntent, number][] = [];
      if (ev)
        list.push([
          notificationIntent("rsvp", "rsvp_reminder", {
            ...base,
            dedupeKey: `seed:rsvp:${ev.id}`,
            athleteId: kid.id,
            title: `Is ${kid.firstName} coming?`,
            body: `${ev.title} · please answer by tomorrow`,
            createdAt: iso(ago(35)),
            data: { eventId: ev.id, startsAt: ev.startsAt, title: ev.title },
          }),
          35,
        ]);
      if (ev2)
        list.push([
          notificationIntent("schedule", "session_changed", {
            ...base,
            dedupeKey: `seed:chg:${ev2.id}`,
            athleteId: kid.id,
            title: "Session moved",
            body: `${ev2.title} now starts 30 minutes later · ${ev2.venue}`,
            createdAt: iso(ago(180)),
            data: { eventId: ev2.id, startsAt: ev2.startsAt, title: ev2.title, venue: ev2.venue },
          }),
          180,
        ]);
      if (inv) {
        list.push([
          notificationIntent("payments", "payment_due", {
            ...base,
            dedupeKey: `seed:due:${inv.id}`,
            athleteId: inv.athleteId,
            title: `Invoice ${inv.number} is due`,
            body: `Due on ${inv.dueOn}`,
            createdAt: iso(ago(60 * 26)),
            data: {
              invoiceId: inv.id,
              amountMinor: inv.amountDue.amountMinor,
              currency: inv.amountDue.currency,
              dueOn: inv.dueOn,
            },
          }),
          60 * 26,
        ]);
        list.push([
          notificationIntent("payments", "payment_failed", {
            ...base,
            dedupeKey: `seed:fail:${inv.id}`,
            athleteId: inv.athleteId,
            title: "Payment failed",
            body: `We couldn't charge your card for ${inv.number}. Update your card to keep the membership active.`,
            createdAt: iso(ago(60 * 5)),
            data: {
              invoiceId: inv.id,
              amountMinor: inv.amountDue.amountMinor,
              currency: inv.amountDue.currency,
              reason: "Card declined",
            },
          }),
          60 * 5,
        ]);
      }
      list.push([
        notificationIntent("safeguarding", "pickup_notice", {
          ...base,
          dedupeKey: `seed:pickup:${kid.id}`,
          athleteId: kid.id,
          title: `${kid.firstName} was collected`,
          body: `Collected by an authorised adult at the main gate.`,
          createdAt: iso(ago(60 * 20)),
          data: { athleteId: kid.id, pickupBy: "Authorised adult", at: iso(ago(60 * 20)) },
        }),
        60 * 20,
      ]);
      list.push([
        notificationIntent("progress", "assessment_published", {
          ...base,
          dedupeKey: `seed:assess:${kid.id}`,
          athleteId: kid.id,
          title: `New assessment for ${kid.firstName}`,
          body: "Coach shared this month's skills assessment.",
          createdAt: iso(ago(60 * 48)),
          data: { assessmentId: `asm_${kid.id}`, athleteId: kid.id },
        }),
        60 * 48,
      ]);
      list.push([
        notificationIntent("marketing", "promotion", {
          ...base,
          dedupeKey: "seed:promo:winter",
          title: "Winter camp early bird",
          body: "Save 15% on the December holiday camp until Friday.",
          createdAt: iso(ago(60 * 72)),
          data: { campaignId: "cmp_winter" },
        }),
        60 * 72,
      ]);
      seedFor(gid, list);
    }

    // Everyone with a login: an announcement + a security notice.
    const recent = world.announcements[0];
    for (const u of world.users) {
      const hasAccess = (world.personas.get(u.id)?.length ?? 0) > 0 || world.consoleRoles.has(u.id);
      if (!hasAccess) continue;
      const list: [NotificationIntent, number][] = [
        [
          notificationIntent("account", "new_sign_in", {
            recipientUserId: u.id,
            dedupeKey: "seed:signin",
            title: "New sign-in",
            body: "iPhone · Dubai. If this wasn't you, change your password.",
            createdAt: iso(ago(60 * 30)),
            data: { device: "iPhone", at: iso(ago(60 * 30)) },
          }),
          60 * 30,
        ],
      ];
      if (recent)
        list.push([
          notificationIntent("announcements", "announcement", {
            recipientUserId: u.id,
            dedupeKey: `seed:ann:${recent.id}`,
            title: recent.title,
            body: recent.body,
            createdAt: recent.publishedAt,
            data: { announcementId: recent.id },
          }),
          Math.max(1, Math.round((t - new Date(recent.publishedAt).getTime()) / 60_000)),
        ]);
      seedFor(u.id, list);
    }

    // Coaches: a message; staff: a safeguarding incident + a receipt.
    for (const s of world.staff) {
      emit(
        notificationIntent("messages", "message", {
          recipientUserId: s.userId,
          dedupeKey: "seed:msg:1",
          title: "Message from the front desk",
          body: "Pitch 2 is closed for maintenance on Thursday — please use Pitch 3.",
          createdAt: iso(ago(95)),
          data: { threadId: "thr_1", fromName: "Hessa Al Suwaidi" },
        }),
        ago(95),
      );
    }
    for (const [uid] of world.consoleRoles) {
      const a = world.athletes[0];
      if (a)
        emit(
          notificationIntent("safeguarding", "incident_reported", {
            recipientUserId: uid,
            dedupeKey: "seed:incident:1",
            athleteId: a.id,
            title: "Incident reported",
            body: `Minor injury logged for ${a.firstName} at training. First aid given.`,
            createdAt: iso(ago(140)),
            data: { incidentId: "inc_1", athleteId: a.id },
          }),
          ago(140),
        );
      const paid = world.invoices.find((i) => i.status === "paid");
      if (paid)
        emit(
          notificationIntent("payments", "payment_received", {
            recipientUserId: uid,
            dedupeKey: `seed:paid:${paid.id}`,
            title: `Payment received · ${paid.number}`,
            body: `${userName(paid.payerUserId)} paid online.`,
            createdAt: iso(ago(300)),
            data: {
              invoiceId: paid.id,
              paymentId: `pay_${paid.id}`,
              amountMinor: paid.total.amountMinor,
              currency: paid.total.currency,
            },
          }),
          ago(300),
        );
    }

    // A realistic spread of provider outcomes on the external channels; some reads.
    let i = 0;
    for (const r of [...deliveries].reverse()) {
      if (r.channel === "in_app" || r.status !== "queued") continue;
      if (r.nextRetryAt && new Date(r.nextRetryAt).getTime() > t) continue; // deferred / digest — still queued
      const at = new Date(new Date(r.createdAt).getTime() + 2000);
      const k = i++ % 11;
      if (k === 3)
        settle(r, "failed", at, r.channel === "push" ? "Device token expired" : "Provider timeout");
      else if (k === 7 && r.channel === "email")
        settle(r, "bounced", at, "Mailbox unavailable (550)");
      else if (k === 9) settle(r, "sent", at);
      else settle(r, "delivered", at);
    }
    inbox.forEach((n, idx) => {
      if (idx % 3 === 2)
        n.readAt = new Date(new Date(n.createdAt).getTime() + 600_000).toISOString();
    });
  };
  if (world.demo) seed();

  // --- reads helpers ----------------------------------------------------------------
  const mine = (u: User) => inbox.filter((n) => n.recipientUserId === u.id);
  const counts = (u: User): NotificationCounts => {
    const list = mine(u);
    const unreadByCategory = Object.fromEntries(
      NOTIFICATION_CATEGORIES.map((c) => [c, 0]),
    ) as Record<NotificationCategory, number>;
    for (const n of list) if (inFolder(n, "unread")) unreadByCategory[n.category] += 1;
    return {
      unread: list.filter((n) => inFolder(n, "unread")).length,
      read: list.filter((n) => inFolder(n, "read")).length,
      archived: list.filter((n) => inFolder(n, "archived")).length,
      unreadByCategory,
    };
  };
  const strip = ({ dedupe: _d, ...n }: Stored): Notification => n;
  const ownOr404 = (u: User, id: string) => {
    const n = inbox.find((x) => x.id === id && x.recipientUserId === u.id);
    if (!n) throw new ApiError("not_found", "Notification not found");
    return n;
  };

  const prefsView = (u: User): PreferencesView => ({
    preference: prefsOf(u.id),
    categories: categoryViews(),
    channels: channelViews(),
    children: [...deps.childIds(u)]
      .map((id) => world.athletes.find((a) => a.id === id))
      .filter((a): a is NonNullable<typeof a> => !!a)
      .map((a) => ({ athleteId: a.id, name: `${a.firstName} ${a.lastName}` })),
    pushDevices: pushDevices.get(u.id)?.size ?? 0,
  });

  const validateClock = (v: string, label: string) => {
    try {
      parseClock(v);
    } catch {
      throw new ApiError("invalid_argument", `${label} must be HH:MM`);
    }
  };
  const validateTimezone = (tz: string) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
    } catch {
      throw new ApiError("invalid_argument", `Unknown timezone "${tz}"`);
    }
  };

  function applyMatrix(target: Preference["matrix"], patch: PreferencePatch["matrix"] | undefined) {
    if (!patch) return;
    for (const [cat, cells] of Object.entries(patch) as [
      NotificationCategory,
      Partial<Record<NotificationChannel, boolean>>,
    ][]) {
      if (!NOTIFICATION_CATEGORIES.includes(cat))
        throw new ApiError("invalid_argument", `Unknown category "${cat}"`);
      for (const [ch, on] of Object.entries(cells ?? {}) as [NotificationChannel, boolean][]) {
        if (!NOTIFICATION_CHANNELS.includes(ch))
          throw new ApiError("invalid_argument", `Unknown channel "${ch}"`);
        if (!on && isLockedCell(cat, ch))
          throw new ApiError(
            "invalid_argument",
            `${CATEGORY_INFO[cat].label} can't be turned off for ${CHANNEL_INFO[ch].label}`,
          );
        if (on && !CHANNEL_INFO[ch].available)
          throw new ApiError(
            "failed_precondition",
            `${CHANNEL_INFO[ch].label} isn't available yet`,
          );
        target[cat][ch] = on;
      }
    }
  }

  function applyModes(
    target: Record<NotificationCategory, DeliveryMode>,
    patch: PreferencePatch["mode"],
  ) {
    if (!patch) return;
    for (const [cat, mode] of Object.entries(patch) as [NotificationCategory, DeliveryMode][]) {
      if (mode !== "instant" && mode !== "digest")
        throw new ApiError("invalid_argument", "Mode must be instant or digest");
      if (mode === "digest" && CATEGORY_INFO[cat].mandatory)
        throw new ApiError(
          "invalid_argument",
          `${CATEGORY_INFO[cat].label} is always sent instantly`,
        );
      target[cat] = mode;
    }
  }

  // --- audience ---------------------------------------------------------------------
  function resolveAudience(a: AnnouncementAudience) {
    const scopePaths = a.scopeIds.map((id) => {
      const s = world.scopes.find((x) => x.id === id) as { path?: string } | undefined;
      if (!s?.path) throw new ApiError("invalid_argument", `Unknown scope ${id}`);
      return s.path;
    });
    for (const id of a.teamIds)
      if (!world.teams.some((t) => t.id === id))
        throw new ApiError("invalid_argument", `Unknown team ${id}`);
    const teams = world.teams.filter(
      (t) =>
        t.status === "active" &&
        (scopePaths.length === 0 ||
          scopePaths.some((p) => t.scopePath === p || t.scopePath.startsWith(`${p}.`))) &&
        (a.teamIds.length === 0 || a.teamIds.includes(t.id)),
    );
    const teamIds = new Set(teams.map((t) => t.id));
    const athletes = new Set(
      world.enrollments
        .filter((e) => e.endedOn === null && teamIds.has(e.teamId))
        .map((e) => e.athleteId as string),
    );
    const personas: AnnouncementPersona[] = a.personas.length
      ? a.personas
      : ["guardian", "athlete", "coach", "staff"];
    const out = new Map<string, AnnouncementPersona>();
    const byPersona: Record<AnnouncementPersona, number> = {
      guardian: 0,
      athlete: 0,
      coach: 0,
      staff: 0,
    };
    const add = (uid: string, p: AnnouncementPersona) => {
      if (out.has(uid)) return;
      out.set(uid, p);
      byPersona[p] += 1;
    };
    if (personas.includes("guardian"))
      for (const g of world.guardians) if (athletes.has(g.athleteId)) add(g.userId, "guardian");
    if (personas.includes("athlete"))
      for (const [uid, aid] of world.athleteLogins) if (athletes.has(aid)) add(uid, "athlete");
    if (personas.includes("coach"))
      for (const asg of world.assignments)
        if (asg.endedOn === null && teamIds.has(asg.teamId)) {
          const s = world.staff.find((x) => x.id === asg.staffId);
          if (s) add(s.userId, "coach");
        }
    if (personas.includes("staff")) for (const [uid] of world.consoleRoles) add(uid, "staff");
    const names: Record<string, string> = {};
    for (const t of world.teams) names[t.id] = t.name;
    for (const s of world.scopes) names[s.id] = s.name;
    return { recipients: [...out.keys()], byPersona, description: describeAudience(a, names) };
  }

  const scheduled: {
    id: string;
    input: Parameters<NotificationsApi["sendAnnouncement"]>[0];
    author: string;
  }[] = [];

  function publishAnnouncement(
    id: Id<"announcement">,
    input: Parameters<NotificationsApi["sendAnnouncement"]>[0],
    author: string,
    at: Date,
  ) {
    const resolved = resolveAudience(input.audience);
    world.announcements.unshift({
      id,
      title: input.title.trim(),
      body: input.body.trim(),
      publishedAt: at.toISOString(),
      audience: resolved.description,
      author,
      pinned: !!input.pinned,
    });
    const before = deliveries.length;
    const channels = [...new Set<NotificationChannel>(["in_app", ...input.channels])];
    for (const uid of resolved.recipients)
      emit(
        notificationIntent("announcements", "announcement", {
          recipientUserId: uid,
          dedupeKey: `ann:${id}`,
          title: input.title.trim(),
          body: input.body.trim(),
          createdAt: at.toISOString(),
          channels,
          data: { announcementId: id },
        }),
        at,
      );
    return { recipients: resolved.recipients.length, deliveries: deliveries.length - before };
  }

  /** Scheduled announcements go out on the first read after their time (fixture "cron"). */
  const flushScheduled = () => {
    const t = now().getTime();
    // Collect first: the loop below removes from `scheduled` while it publishes.
    const due = scheduled.filter((s) => s.input.sendAt && new Date(s.input.sendAt).getTime() <= t);
    for (const s of due) {
      scheduled.splice(scheduled.indexOf(s), 1);
      publishAnnouncement(s.id as Id<"announcement">, s.input, s.author, new Date(s.input.sendAt!));
    }
  };

  const logRow = (r: DeliveryRecord): DeliveryLogRow => {
    const meta = titles.get(r.notificationId);
    return {
      ...r,
      recipientName: userName(r.recipientUserId),
      title: meta?.title ?? "—",
      category: meta?.category ?? "announcements",
      kind: meta?.kind ?? "",
      canRetry: r.status === "failed" && r.nextRetryAt !== null,
    };
  };

  const settingsView = (u: User): AdminNotificationSettings => {
    const role = roleOf(u);
    const sent = new Map<string, number>();
    for (const r of deliveries) {
      const m = titles.get(r.notificationId);
      if (m) sent.set(`${m.category}.${m.kind}`, (sent.get(`${m.category}.${m.kind}`) ?? 0) + 1);
    }
    return {
      templates: TEMPLATES.map((tp) => ({
        ...tp,
        mandatory: tp.key === "payments.payment_failed" || CATEGORY_INFO[tp.category].mandatory,
        sent30d: sent.get(tp.key) ?? 0,
      })),
      defaults: defaults.matrix,
      modes: defaults.modes,
      quietHours: defaults.quietHours,
      digestAt: defaults.digestAt,
      categories: categoryViews(),
      channels: channelViews(),
      canEdit: !!role && (ANNOUNCE_ROLES as readonly string[]).includes(role),
    };
  };

  const methods: NotificationsApi = {
    notifications: (query = {}) =>
      run(() => {
        const u = currentUser();
        flushScheduled();
        const folder = query.folder ?? "all";
        const list = mine(u)
          .filter((n) => inFolder(n, folder))
          .filter((n) => !query.category || n.category === query.category)
          .filter((n) => !query.athleteId || n.athleteId === query.athleteId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const p = page(list, query.cursor, clampLimit(query.limit));
        return { items: p.items.map(strip), nextCursor: p.nextCursor, counts: counts(u) };
      }),

    notificationCounts: () =>
      run(() => {
        flushScheduled();
        return counts(currentUser());
      }),

    markNotifications: (input) =>
      idempotent("markNotifications", input.idempotencyKey, () => {
        const u = currentUser();
        const targets = input.ids === "all" ? mine(u) : input.ids.map((id) => ownOr404(u, id));
        const at = now().toISOString();
        let updated = 0;
        for (const n of targets) {
          const before = `${n.readAt}|${n.archivedAt}`;
          if (input.action === "read") n.readAt ??= at;
          else if (input.action === "unread") n.readAt = null;
          else if (input.action === "archive") {
            n.archivedAt ??= at;
            n.readAt ??= at;
          } else n.archivedAt = null;
          if (`${n.readAt}|${n.archivedAt}` !== before) updated += 1;
        }
        return { updated };
      }),

    async actOnNotification(input) {
      const u = currentUser();
      const n = ownOr404(u, input.notificationId);
      const action = n.actions.find((a) => a.kind === input.action);
      if (!action)
        throw new ApiError(
          "failed_precondition",
          "That action isn't available on this notification",
        );
      if (action.navigates)
        throw new ApiError("failed_precondition", "Open the notification to continue");
      if (input.action === "rsvp_going" || input.action === "rsvp_not_going") {
        const eventId = n.data.eventId;
        if (typeof eventId !== "string" || !n.athleteId)
          throw new ApiError("failed_precondition", "This reminder isn't linked to a session");
        await deps.respondRsvp({
          idempotencyKey: `${input.idempotencyKey}:rsvp`,
          eventId: eventId as Id<"event">,
          athleteId: n.athleteId as Id<"athlete">,
          status: input.action === "rsvp_going" ? "confirmed" : "declined",
        });
      }
      return idempotent("actOnNotification", input.idempotencyKey, () => {
        n.actedWith = input.action;
        n.readAt ??= now().toISOString();
        return strip(n);
      });
    },

    notificationPreferences: () => run(() => prefsView(currentUser())),

    updateNotificationPreferences: (input) =>
      idempotent("updateNotificationPreferences", input.idempotencyKey, () => {
        const u = currentUser();
        const draft = structuredClone(prefsOf(u.id));
        const { patch } = input;
        if (patch.timezone !== undefined) {
          validateTimezone(patch.timezone);
          draft.timezone = patch.timezone;
        }
        if (patch.quietHours) {
          validateClock(patch.quietHours.start, "Quiet hours start");
          validateClock(patch.quietHours.end, "Quiet hours end");
          draft.quietHours = { ...patch.quietHours };
        }
        if (patch.digestAt !== undefined) {
          validateClock(patch.digestAt, "Digest time");
          draft.digestAt = patch.digestAt;
        }
        applyMatrix(draft.matrix, patch.matrix);
        applyModes(draft.mode, patch.mode);
        if (patch.children) {
          const mineKids = deps.childIds(u);
          for (const [athleteId, child] of Object.entries(patch.children)) {
            if (!mineKids.has(athleteId))
              throw new ApiError(
                "permission_denied",
                "You can only set preferences for your own children",
              );
            if (child === null) {
              delete draft.children[athleteId];
              continue;
            }
            const next = { ...draft.children[athleteId], ...child };
            // Locked cells can't be overridden off per child either.
            if (child.matrix) {
              const probe = structuredClone(draft.matrix);
              applyMatrix(probe, child.matrix);
            }
            draft.children[athleteId] = next;
          }
        }
        prefs.set(u.id, draft);
        return prefsView(u);
      }),

    registerPushDevice: (input) =>
      idempotent("registerPushDevice", input.idempotencyKey, () => {
        const u = currentUser();
        if (!input.token.trim())
          throw new ApiError("invalid_argument", "A device token is required");
        const set = pushDevices.get(u.id) ?? new Set<string>();
        set.add(`${input.platform}:${input.token}`);
        pushDevices.set(u.id, set);
        return { devices: set.size };
      }),

    adminNotificationSettings: () =>
      run(() => {
        const u = currentUser();
        requireConsole(u);
        return settingsView(u);
      }),

    updateNotificationDefaults: (input) =>
      idempotent("updateNotificationDefaults", input.idempotencyKey, () => {
        const u = currentUser();
        requireAnnouncer(u);
        const matrix = structuredClone(defaults.matrix);
        const modes = { ...defaults.modes };
        applyMatrix(matrix, input.matrix);
        applyModes(modes, input.modes);
        if (input.quietHours) {
          validateClock(input.quietHours.start, "Quiet hours start");
          validateClock(input.quietHours.end, "Quiet hours end");
        }
        if (input.digestAt) validateClock(input.digestAt, "Digest time");
        defaults.matrix = matrix;
        defaults.modes = modes;
        if (input.quietHours) defaults.quietHours = { ...input.quietHours };
        if (input.digestAt) defaults.digestAt = input.digestAt;
        return settingsView(u);
      }),

    adminAudienceOptions: () =>
      run((): AudienceOptions => {
        requireConsole(currentUser());
        const branchName = (id: string) => world.scopes.find((s) => s.id === id)?.name ?? "—";
        return {
          scopes: world.scopes
            .map((s) => {
              const raw = s as unknown as { kind?: string; type?: string; status?: string };
              return {
                id: s.id,
                name: s.name,
                kind: raw.type ?? raw.kind ?? "scope",
                path: s.path,
                status: raw.status,
              };
            })
            .filter((s) => s.status !== "archived" && s.kind !== "team")
            .map(({ status: _s, ...s }) => s),
          teams: world.teams
            .filter((t) => t.status === "active")
            .map((t) => ({
              id: t.id,
              name: t.name,
              branchScopeId: t.branchScopeId,
              branchName: branchName(t.branchScopeId),
              sportKey: t.sportKey,
            })),
          personas: (Object.keys(PERSONA_LABELS) as AnnouncementPersona[]).map((persona) => ({
            persona,
            ...PERSONA_LABELS[persona],
          })),
        };
      }),

    previewAudience: (audience) =>
      run((): AudiencePreview => {
        requireConsole(currentUser());
        const r = resolveAudience(audience);
        return {
          recipients: r.recipients.length,
          byPersona: r.byPersona,
          description: r.description,
          sample: r.recipients.slice(0, 5).map(userName),
        };
      }),

    sendAnnouncement: (input) =>
      idempotent("sendAnnouncement", input.idempotencyKey, () => {
        const u = currentUser();
        requireAnnouncer(u);
        const title = input.title.trim();
        const body = input.body.trim();
        if (!title) throw new ApiError("invalid_argument", "A title is required");
        if (title.length > 120)
          throw new ApiError("invalid_argument", "Keep the title under 120 characters");
        if (!body) throw new ApiError("invalid_argument", "A message is required");
        if (body.length > 4000)
          throw new ApiError("invalid_argument", "Keep the message under 4,000 characters");
        for (const ch of input.channels) {
          if (!NOTIFICATION_CHANNELS.includes(ch))
            throw new ApiError("invalid_argument", `Unknown channel "${ch}"`);
          if (!CHANNEL_INFO[ch].available)
            throw new ApiError(
              "failed_precondition",
              `${CHANNEL_INFO[ch].label} isn't available yet`,
            );
        }
        const at = now();
        if (input.sendAt !== null) {
          const when = new Date(input.sendAt);
          if (Number.isNaN(when.getTime()))
            throw new ApiError("invalid_argument", "Invalid send time");
          if (when.getTime() <= at.getTime())
            throw new ApiError("invalid_argument", "Pick a time in the future, or send now");
        }
        const resolved = resolveAudience(input.audience);
        if (resolved.recipients.length === 0)
          throw new ApiError("failed_precondition", "Nobody matches this audience");
        const id = nextId("ann") as Id<"announcement">;
        const author = `${u.firstName} ${u.lastName}`;
        if (input.sendAt !== null) {
          scheduled.push({ id, input, author });
          return {
            announcementId: id,
            status: "scheduled" as const,
            recipients: resolved.recipients.length,
            deliveries: 0,
            sendAt: new Date(input.sendAt).toISOString(),
          };
        }
        const r = publishAnnouncement(id, input, author, at);
        return {
          announcementId: id,
          status: "sent" as const,
          recipients: r.recipients,
          deliveries: r.deliveries,
          sendAt: at.toISOString(),
        };
      }),

    adminDeliveryLog: (query = {}) =>
      run(() => {
        requireConsole(currentUser());
        flushScheduled();
        const q = query.q?.trim().toLowerCase();
        const rows = deliveries
          .map(logRow)
          .filter((r) => !query.channel || r.channel === query.channel)
          .filter((r) => !query.category || r.category === query.category)
          .filter(
            (r) =>
              !q || r.recipientName.toLowerCase().includes(q) || r.title.toLowerCase().includes(q),
          );
        const totals = { queued: 0, sent: 0, delivered: 0, failed: 0, bounced: 0 } as Record<
          DeliveryStatus,
          number
        >;
        for (const r of rows) totals[r.status] += 1;
        const filtered = rows
          .filter((r) => !query.status || r.status === query.status)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const p = page(filtered, query.cursor, clampLimit(query.limit ?? 50));
        return { items: p.items, nextCursor: p.nextCursor, totals };
      }),

    retryDelivery: (input) =>
      idempotent("retryDelivery", input.idempotencyKey, () => {
        requireAnnouncer(currentUser());
        const r = deliveries.find((d) => d.id === input.deliveryId);
        if (!r) throw new ApiError("not_found", "Delivery not found");
        if (r.status === "bounced")
          throw new ApiError(
            "failed_precondition",
            "Bounced — the address or device is invalid; retrying won't help",
          );
        if (r.status !== "failed")
          throw new ApiError(
            "failed_precondition",
            `Only failed deliveries can be retried (this one is ${r.status})`,
          );
        if (r.nextRetryAt === null) throw new ApiError("failed_precondition", "Retries exhausted");
        Object.assign(r, recordDelivery(r, "queued", now()));
        return logRow(r);
      }),
  };

  return {
    methods,
    /** For other fixture modules (safety, commerce, scheduling): deliver an intent. */
    emit: (intent: NotificationIntent) => emit(intent),
    /** Test hook: the raw delivery records. */
    deliveries: () => deliveries as readonly DeliveryRecord[],
    mandatoryChannels: MANDATORY_CHANNELS,
  };
}

export type NotificationModule = ReturnType<typeof notificationModule>;
