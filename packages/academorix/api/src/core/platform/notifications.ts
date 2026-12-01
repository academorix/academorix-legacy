import { consoleRolesWith } from "@academorix/iam";
import type {
  AnnouncementAudience,
  BackgroundJob,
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

import type { Idempotent } from "../idempotency";

/*
 * Notification center — the API surface (`services/academorix/notifications` later).
 * Inbox and preferences belong to the signed-in user; the console reads the academy's
 * defaults, templates and delivery log, and sends announcements. Tenant and recipient
 * always come from the session.
 */

/** Roles that may send announcements and edit the academy's notification defaults. */
/** Derived from @academorix/iam (`announcements.send`). */
export const ANNOUNCE_ROLES = consoleRolesWith("announcements.send");

export interface NotificationQuery {
  folder?: InboxFolder;
  category?: NotificationCategory;
  /** Guardians: only notifications about this child. */
  athleteId?: Id<"athlete">;
  /** Activity's tabs (R1-08): what waits for this person, or the news (kept 30 days). */
  tab?: "needs-you" | "updates";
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
  /** Items that wait for this person and are not answered (R1-08): the only count on Activity's badge. Reading does not lower it. */
  needsYou: number;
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
  /** The academy's own wording, if any (ACA-379): live, saved as a draft, or the standard text. */
  copy: "standard" | "draft" | "published";
}

/** The hops a failed WhatsApp send falls back to (transactional only), in the academy's order. */
export type FallbackChannel = "sms" | "email";

/** Meta's approval state for one template language; `MISSING` = not created in WhatsApp Manager. */
export type WhatsAppTemplateStatus =
  | "APPROVED"
  | "PENDING"
  | "REJECTED"
  | "PAUSED"
  | "DISABLED"
  | "MISSING";

/** One "Send test" to the caller's own address / device / number. */
export interface ChannelTestResult {
  channel: string;
  status: "sent" | "skipped" | "failed";
  /** Why it was skipped or failed, in English (a provider code at worst); null when sent. */
  note: string | null;
}

/**
 * #65: the emails Settings → Notifications → Email branding previews (sample content only, in the
 * caller's academy frame — the server reads the branding, never the client).
 */
export const EMAIL_BRANDING_TEMPLATES = [
  "magic-link",
  "staff-invite",
  "family-invite",
  "reset-password",
  "verify-email",
  "payment-due",
  "payment-receipt",
  "session-change",
] as const;
export type EmailBrandingTemplate = (typeof EMAIL_BRANDING_TEMPLATES)[number];

export interface EmailBrandingPreview {
  template: string;
  locale: string;
  subject: string;
  /** The full email document — render it in a sandboxed frame only. */
  html: string;
}

/** Channels an academy may reword (in-app keeps the producer's text). */
export type CopyChannel = "push" | "sms" | "whatsapp" | "email";

export interface CopyVersion {
  subject: string | null;
  body: string;
  version: number;
  updatedAt: Iso;
  /** The copy filled with the sample values (what a recipient would read). */
  preview: { subject: string | null; body: string };
}

/** `GET /notifications/admin/templates/:key/:locale` — the academy's own wording (backlog 2.47). */
export interface TemplateCopy {
  key: string;
  locale: string;
  canEdit: boolean;
  /** The `{{variables}}` this key allows, with the sample the preview uses. */
  variables: readonly { name: string; sample: string }[];
  channels: readonly {
    channel: CopyChannel;
    /** sms / whatsapp send the body only. */
    hasSubject: boolean;
    draft: CopyVersion | null;
    published: CopyVersion | null;
  }[];
}

export interface SaveTemplateCopyInput {
  key: string;
  locale: string;
  channel: CopyChannel;
  /** `removed` returns the channel to the standard text. */
  status: "draft" | "published" | "removed";
  subject?: string | null;
  body?: string;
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
  /** After a failed WhatsApp send, try these in order; empty = no fallback. */
  fallback: readonly FallbackChannel[];
  whatsappTemplate: {
    name: string;
    languages: readonly { language: string; status: WhatsAppTemplateStatus }[];
  };
  canEdit: boolean;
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
  /**
   * `sending`: recorded, fanning out in the background (ACA-2120; progress on `announcements()`);
   * `scheduled`: released at `sendAt`; `sent`: nobody to send to.
   */
  status: "sending" | "sent" | "scheduled";
  recipients: number;
  /** Always 0: the fan-out runs in the background (kept for older clients). */
  deliveries: number;
  sendAt: Iso;
}

export interface DeliveryLogQuery {
  status?: DeliveryStatus;
  channel?: NotificationChannel;
  category?: NotificationCategory;
  /** One announcement's sends only; the totals then count that announcement's sends (ACA-2134). */
  announcementId?: string;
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
  /** The server decides: false for anything but a failed delivery, and for a recipient an announcement never reached. */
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
  /** The caller's running (and last day's finished) background jobs — the "Running" group. */
  backgroundJobs(): Promise<{ items: readonly BackgroundJob[] }>;
  /**
   * Run a failed queued job again from its last checkpoint (V2), only when the job says
   * `retryable`. `failed_precondition` when it can't run again; `job_already_running` /
   * `job_scope_locked` (with the running job's id in `details`) while another job holds its key.
   */
  retryBackgroundJob(input: Idempotent & { id: string }): Promise<BackgroundJob>;
  /**
   * Discard a failed queued job (ACA-2467): the input kept for "Try again" is deleted and the job
   * can no longer be retried. Same rule as retry (the member's own job, while `retryable`);
   * `failed_precondition` when there is nothing to discard.
   */
  discardBackgroundJob(input: Idempotent & { id: string }): Promise<BackgroundJob>;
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
      fallback?: readonly FallbackChannel[];
    },
  ): Promise<AdminNotificationSettings>;
  /** A test message on one channel to the caller only (`notifications.settings.edit`). */
  testNotificationChannel(
    input: Idempotent & { channel: NotificationChannel },
  ): Promise<ChannelTestResult>;
  /** #65: one sample email in the academy's own frame (`console.access`). */
  emailBrandingPreview(input: {
    template: EmailBrandingTemplate;
    locale?: string;
  }): Promise<EmailBrandingPreview>;
  /** #65: that sample email to the caller's own address (`notifications.settings.edit`). */
  sendEmailBrandingTest(
    input: Idempotent & { template: EmailBrandingTemplate; locale?: string },
  ): Promise<ChannelTestResult>;
  /** The academy's wording for one catalogue notification in one language (`console.access`). */
  notificationTemplateCopy(input: { key: string; locale: string }): Promise<TemplateCopy>;
  /** Save a draft, publish or remove (`notifications.settings.edit`); refuses an unlisted variable. */
  saveNotificationTemplateCopy(input: Idempotent & SaveTemplateCopyInput): Promise<TemplateCopy>;
  adminAudienceOptions(): Promise<AudienceOptions>;
  previewAudience(audience: AnnouncementAudience): Promise<AudiencePreview>;
  sendAnnouncement(input: Idempotent & AnnouncementInput): Promise<AnnouncementSendResult>;
  adminDeliveryLog(query?: DeliveryLogQuery): Promise<DeliveryLogPage>;
  /** Re-queues a `failed` delivery; `failed_precondition` for bounced / delivered / exhausted, and for a recipient an announcement never reached (send it to them again). */
  retryDelivery(input: Idempotent & { deliveryId: string }): Promise<DeliveryLogRow>;
}

/**
 * An announcement is still being sent in the background (ACA-2120) and carries progress (staff
 * who may send): the feed refetches every few seconds until none is. Families never poll.
 */
export const announcementsSending = (
  list: readonly { status?: string; progress?: unknown }[] | undefined,
): boolean => list?.some((a) => a.status === "sending" && Boolean(a.progress)) ?? false;
