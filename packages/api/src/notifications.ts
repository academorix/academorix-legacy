import { consoleRolesWith } from "@academorix/iam";
import type {
  AnnouncementAudience,
  AnnouncementPersona,
  ChannelMatrix,
  ChildPreference,
  DeliveryMode,
  DeliveryRecord,
  DeliveryStatus,
  Id,
  InboxFolder,
  InlineActionKind,
  Iso,
  Notification,
  NotificationCategory,
  NotificationChannel,
  Preference,
  QuietHours,
} from "@academorix/domain";

/*
 * Notification center — the API surface (`services/academorix/notifications` later).
 * Inbox and preferences belong to the signed-in user; the console reads the academy's
 * defaults, templates and delivery log, and sends announcements. Tenant and recipient
 * always come from the session.
 */

interface Idempotent {
  idempotencyKey: string;
}

/** Roles that may send announcements and edit the academy's notification defaults. */
/** Derived from @academorix/iam (`announcements.send`). */
export const ANNOUNCE_ROLES = consoleRolesWith("announcements.send");

export interface NotificationQuery {
  folder?: InboxFolder;
  category?: NotificationCategory;
  /** Guardians: only notifications about this child. */
  athleteId?: Id<"athlete">;
  cursor?: string;
  /** ≤ 100, default 30. */
  limit?: number;
}

export interface NotificationCounts {
  unread: number;
  read: number;
  archived: number;
  /** Unread per category (for filter chips). */
  unreadByCategory: Record<NotificationCategory, number>;
}

export interface NotificationPage {
  items: readonly Notification[];
  nextCursor: string | null;
  counts: NotificationCounts;
}

export type MarkAction = "read" | "unread" | "archive" | "unarchive";

export interface CategoryView {
  category: NotificationCategory;
  label: string;
  description: string;
  mandatory: boolean;
  /** Why a row can't be muted; null when it can. Failed payments are mandatory within `payments`. */
  mandatoryReason: string | null;
  /** Cells that are locked on. */
  locked: readonly NotificationChannel[];
}

export interface ChannelView {
  channel: NotificationChannel;
  label: string;
  /** False while the provider isn't wired ("Coming later"). */
  available: boolean;
}

/** `GET /me/notification-preferences` */
export interface PreferencesView {
  preference: Preference;
  categories: readonly CategoryView[];
  channels: readonly ChannelView[];
  /** Guardians: the children per-child settings apply to. */
  children: readonly { athleteId: Id<"athlete">; name: string }[];
  /** Devices registered for push on this account. */
  pushDevices: number;
}

export interface PreferencePatch {
  timezone?: string;
  quietHours?: QuietHours;
  digestAt?: string;
  mode?: Partial<Record<NotificationCategory, DeliveryMode>>;
  matrix?: Partial<Record<NotificationCategory, Partial<Record<NotificationChannel, boolean>>>>;
  /** `null` clears a child's overrides. */
  children?: Record<string, ChildPreference | null>;
}

export interface NotificationTemplate {
  /** `category.kind`, e.g. `payments.payment_failed`. */
  key: string;
  category: NotificationCategory;
  name: string;
  description: string;
  channels: readonly NotificationChannel[];
  /** React Email template in `@academorix/emails`, or null for push/in-app only. */
  emailTemplate: string | null;
  mandatory: boolean;
  /** Sent in the last 30 days (fixture: seeded). */
  sent30d: number;
}

/** `GET /admin/notifications/settings` — Settings → Notifications. */
export interface AdminNotificationSettings {
  templates: readonly NotificationTemplate[];
  defaults: ChannelMatrix;
  modes: Record<NotificationCategory, DeliveryMode>;
  quietHours: QuietHours;
  digestAt: string;
  categories: readonly CategoryView[];
  channels: readonly ChannelView[];
  canEdit: boolean;
}

/** The template catalog (console Settings → Notifications). One list: the fixture and the backend both read it. */
export const NOTIFICATION_TEMPLATES: readonly Omit<
  NotificationTemplate,
  "mandatory" | "sent30d"
>[] = [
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

/** Audience personas for announcements (labels shown in the console composer). */
export const ANNOUNCEMENT_PERSONA_LABELS: Record<
  AnnouncementPersona,
  { label: string; description: string }
> = {
  guardian: { label: "Guardians", description: "Parents and carers of athletes in the audience" },
  athlete: { label: "Athletes", description: "Athletes with their own login" },
  coach: { label: "Coaches", description: "Coaches assigned to the teams" },
  staff: { label: "Staff", description: "Console staff (owner, admin, front desk…)" },
};

export interface AudienceOptions {
  scopes: readonly { id: Id<"scope">; name: string; kind: string; path: string }[];
  teams: readonly {
    id: Id<"team">;
    name: string;
    branchScopeId: Id<"scope">;
    branchName: string;
    sportKey: string;
  }[];
  personas: readonly { persona: AnnouncementPersona; label: string; description: string }[];
}

export interface AudiencePreview {
  recipients: number;
  byPersona: Record<AnnouncementPersona, number>;
  description: string;
  /** Up to 5 recipient names, for the review step. */
  sample: readonly string[];
}

export interface AnnouncementInput {
  audience: AnnouncementAudience;
  /** In-app is always included. SMS / WhatsApp are refused until available. */
  channels: readonly NotificationChannel[];
  title: string;
  body: string;
  pinned?: boolean;
  /** Null = now; a future ISO time schedules it. */
  sendAt: Iso | null;
}

export interface AnnouncementSendResult {
  announcementId: Id<"announcement">;
  status: "sent" | "scheduled";
  recipients: number;
  /** Deliveries queued (all channels, after each recipient's preferences). */
  deliveries: number;
  sendAt: Iso;
}

export interface DeliveryLogQuery {
  status?: DeliveryStatus;
  channel?: NotificationChannel;
  category?: NotificationCategory;
  /** Recipient name or title contains. */
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface DeliveryLogRow extends DeliveryRecord {
  recipientName: string;
  title: string;
  category: NotificationCategory;
  kind: string;
  canRetry: boolean;
}

export interface DeliveryLogPage {
  items: readonly DeliveryLogRow[];
  nextCursor: string | null;
  totals: Record<DeliveryStatus, number>;
}

export interface NotificationsApi {
  // inbox (any signed-in user)
  notifications(query?: NotificationQuery): Promise<NotificationPage>;
  /** Cheap badge read for the header bell. */
  notificationCounts(): Promise<NotificationCounts>;
  markNotifications(
    input: Idempotent & { ids: readonly string[] | "all"; action: MarkAction },
  ): Promise<{ updated: number }>;
  /**
   * A safe inline action. RSVP answers go through the schedule rules (same checks as
   * `respondRsvp`); `pay` is refused — the client navigates to the pay sheet instead.
   */
  actOnNotification(
    input: Idempotent & { notificationId: string; action: InlineActionKind },
  ): Promise<Notification>;

  // preferences
  notificationPreferences(): Promise<PreferencesView>;
  /** Locked (mandatory) cells can't be switched off: `invalid_argument`. */
  updateNotificationPreferences(
    input: Idempotent & { patch: PreferencePatch },
  ): Promise<PreferencesView>;
  registerPushDevice(
    input: Idempotent & { platform: "ios" | "android" | "web"; token: string },
  ): Promise<{ devices: number }>;

  // console
  adminNotificationSettings(): Promise<AdminNotificationSettings>;
  updateNotificationDefaults(
    input: Idempotent & {
      matrix?: PreferencePatch["matrix"];
      modes?: PreferencePatch["mode"];
      quietHours?: QuietHours;
      digestAt?: string;
    },
  ): Promise<AdminNotificationSettings>;
  adminAudienceOptions(): Promise<AudienceOptions>;
  previewAudience(audience: AnnouncementAudience): Promise<AudiencePreview>;
  sendAnnouncement(input: Idempotent & AnnouncementInput): Promise<AnnouncementSendResult>;
  adminDeliveryLog(query?: DeliveryLogQuery): Promise<DeliveryLogPage>;
  /** Re-queues a `failed` delivery; `failed_precondition` for bounced / delivered / exhausted. */
  retryDelivery(input: Idempotent & { deliveryId: string }): Promise<DeliveryLogRow>;
}
