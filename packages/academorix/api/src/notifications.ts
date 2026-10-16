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
  /** Sent in the last 30 days. */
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

export type ChannelTestChannel = "email" | "sms" | "whatsapp" | "push";

export interface ChannelTestResult {
  channel: ChannelTestChannel;
  status: "sent" | "skipped" | "failed";
  /** Why it was not sent; null when sent. */
  note: string | null;
}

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
  /** Optional translations; the default title/body are the fallback when a locale is absent. */
  translations?: Partial<Record<"ar" | "ru", { title: string; body: string }>>;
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

/** Template locale (en / ar / ru). These are the only locales an academy may override. */
export type TemplateLocale = "en" | "ar" | "ru";

/** A row in the template catalogue (admin only). */
export interface NotificationTemplateRow {
  /** `category.kind`, e.g. `payments.payment_failed`. */
  key: string;
  category: NotificationCategory;
  name: string;
  description: string;
  channels: readonly NotificationChannel[];
  /** React Email template in `@academorix/emails`, or null for push/in-app only. */
  emailTemplate: string | null;
  mandatory: boolean;
  /** Sent in the last 30 days. */
  sent30d: number;
  /** Per-locale override status (one entry per locale: en, ar, ru). */
  overrides: readonly {
    locale: TemplateLocale;
    publishedVersion: number | null;
    latestVersion: number | null;
  }[];
}

/** A saved override version (one per save, append-only). */
export interface TemplateOverrideVersion {
  version: number;
  locale: TemplateLocale;
  title: string | null;
  body: string;
  createdBy: string;
  createdAt: string;
}

/** Preview channel (in_app / push / email) with rendered title and body. */
export interface TemplatePreview {
  channel: NotificationChannel;
  title: string;
  body: string;
}

export interface TemplateListQuery {
  q?: string;
  category?: NotificationCategory;
  channel?: NotificationChannel;
  mandatory?: boolean;
  sort?: "name" | "sent30d";
  cursor?: string;
  limit?: number;
}

export interface TemplateListPage {
  items: readonly NotificationTemplateRow[];
  nextCursor: string | null;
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
  /** Revokes the caller's own push device (sign-out); unknown / foreign tokens are a no-op. */
  unregisterPushDevice(input: { token: string }): Promise<{ devices: number }>;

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

  // template catalogue (admin only)
  /** Cursor-paginated template list; client-side sorting/filtering when exhausted. */
  adminNotificationTemplates(query?: TemplateListQuery): Promise<TemplateListPage>;
  /** All saved versions for a template+locale (admin reads only). */
  templateOverrides(key: string): Promise<{ versions: readonly TemplateOverrideVersion[] }>;
  /** Save a new draft version (does not publish). */
  saveTemplateOverride(
    input: Idempotent & {
      key: string;
      locale: TemplateLocale;
      title?: string | null;
      body: string;
    },
  ): Promise<{ overrideId: string; version: number }>;
  /** Publish a saved version (applies it to deliveries). */
  publishTemplateOverride(
    input: Idempotent & { key: string; locale: TemplateLocale; version: number },
  ): Promise<{ overrideId: string; publishedVersion: number }>;
  /** Revert to previous version or built-in (unpublish). */
  revertTemplateOverride(
    input: Idempotent & { key: string; locale: TemplateLocale },
  ): Promise<{ overrideId: string; publishedVersion: number | null }>;
  /** Preview with sample data or a draft (no save). */
  previewTemplate(input: {
    key: string;
    locale: TemplateLocale;
    title?: string | null;
    body?: string;
  }): Promise<{ channels: readonly TemplatePreview[] }>;
  /** One test message on a channel to the caller's own address / number / devices (13.8). */
  sendChannelTest(input: Idempotent & { channel: ChannelTestChannel }): Promise<ChannelTestResult>;
}
