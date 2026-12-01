import {
  DEFAULT_QUIET_HOURS,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  defaultMatrix,
  type SmsProviderId,
  isLockedCell,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Notification preferences (spec 057 V.23) as spec 049 keys: data and pure validators only (the
 * Settings Service's registry and `pnpm academorix gen settings` import it). Every key is rendered by the
 * hand-written "notifications" page.
 *
 * The values are still stored and read by this service (`PUT /notifications/preferences`,
 * `PUT /notifications/settings`), which keeps the mandatory-kind locks and quiet-hours bypass.
 * `operatorOnly` closes the generic `PUT /settings/values` path so a value can't be written where
 * nothing reads it. shortcut: two stores until the notifications store moves into the Settings
 * Service; drop operatorOnly then.
 */

/**
 * `notifications.sending.stuckMinutes`'s default and bounds: how long a delivery may stay claimed
 * (`sending`) before the reaper settles it. Capped at 30 so a safeguarding alert the provider never
 * saw is never held back for long.
 */
export const DEFAULT_SENDING_STUCK_MINUTES = 15;
export const SENDING_STUCK_MINUTES_RANGE = { min: 5, max: 30 } as const;

const EDIT = { tenant: "notifications.settings.edit" } as const;
const OWNED = { operatorOnly: true, permission: EDIT } as const;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function quietHoursError(v: unknown): string | null {
  if (!isObj(v) || typeof v.enabled !== "boolean") return "Choose whether quiet hours are on";
  return typeof v.start === "string" &&
    typeof v.end === "string" &&
    CLOCK.test(v.start) &&
    CLOCK.test(v.end)
    ? null
    : "Times are HH:MM";
}

/** A partial category × channel matrix; a mandatory cell can never be turned off. */
export function matrixError(v: unknown): string | null {
  if (!isObj(v)) return "Choose a channel for each kind of notification";
  for (const [c, row] of Object.entries(v)) {
    if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(c) || !isObj(row))
      return "Unknown kind of notification";
    for (const [ch, on] of Object.entries(row)) {
      if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(ch) || typeof on !== "boolean")
        return "Unknown channel";
      if (!on && isLockedCell(c as NotificationCategory, ch as NotificationChannel))
        return "This notification can't be turned off";
    }
  }
  return null;
}

const UI = { customPage: "notifications" } as const;

/*
 * The academy's own SMS provider credentials (BYO model, spec 048 7.2, row 2.8) are `secret` keys:
 * sealed under the academy's data key by settings, written by the SMS provider page (`sms-api.ts`,
 * its custom page), and readable in plaintext by this module only (`sms-config.ts`). One key per
 * provider; the value is the provider's credential fields as a JSON object string.
 *
 * Written, replaced and cleared only with `notifications.providers.manage` (ACA-2676), on every
 * path: the SMS provider page and the generic `PUT /settings/values` / reset both check this
 * definition. Not `notifications.settings.edit` (a branch manager's notification defaults) and not
 * `settings.tenant.edit`; guests of an organization that requires single sign-on never hold it.
 */
const SECRET_EDIT = { tenant: "notifications.providers.manage" } as const;

/** The Setting Key holding an academy's credentials for `provider`. */
export const smsCredentialsKey = (provider: SmsProviderId) =>
  `notifications.providers.sms.${provider}.credentials`;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Finance copy-to addresses: at most 5, each a plain e-mail address, no repeats. */
export function financeCopyToError(v: unknown): string | null {
  if (!Array.isArray(v)) return "Enter e-mail addresses";
  if (v.length > 5) return "Up to 5 addresses";
  if (!v.every((a) => typeof a === "string" && a.length <= 254 && EMAIL.test(a)))
    return "Enter valid e-mail addresses";
  return new Set(v.map((a: string) => a.toLowerCase())).size === v.length
    ? null
    : "An address is listed twice";
}

// Finance e-mails (settings audit 2026-10-18, v1.0): read through the Registry, so no operatorOnly.
const FINANCE = {
  sensitivity: "public",
  page: "financeEmails",
  group: "copies",
  surfaces: ["console"],
} as const;

export default defineSettings("notifications", {
  "emails.finance.copyTo": {
    ...FINANCE,
    type: "string[]",
    default: [],
    scopes: ["tenant", "node"],
    permission: { tenant: "settings.tenant.edit", node: "settings.tenant.edit" },
    validate: financeCopyToError,
    i18n: {
      label: "setting.emails.finance.copyTo",
      description: "setting.emails.finance.copyTo.description",
    },
    keywords: ["email", "copy", "bcc", "accounts", "invoice", "receipt"],
    order: 1,
  },
  "emails.finance.attachPdf": {
    ...FINANCE,
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    i18n: {
      label: "setting.emails.finance.attachPdf",
      description: "setting.emails.finance.attachPdf.description",
    },
    keywords: ["email", "PDF", "attachment", "invoice"],
    order: 2,
  },
  "notifications.quietHours": {
    type: "json",
    default: DEFAULT_QUIET_HOURS,
    scopes: ["tenant", "user"],
    ...OWNED,
    perTenantUser: true,
    validate: quietHoursError,
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.quietHours",
      description: "setting.notifications.quietHours.description",
    },
    keywords: ["quiet", "night", "silent", "do not disturb"],
    page: "notifications",
    group: "delivery",
    order: 1,
    ui: UI,
    surfaces: ["console", "mobile"],
  },
  "notifications.preferences": {
    type: "json",
    default: defaultMatrix(),
    scopes: ["tenant", "user"],
    ...OWNED,
    perTenantUser: true,
    validate: matrixError,
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.preferences",
      description: "setting.notifications.preferences.description",
    },
    keywords: ["push", "email", "sms", "whatsapp", "alerts"],
    page: "notifications",
    group: "channels",
    order: 1,
    ui: UI,
    surfaces: ["console", "mobile"],
  },
  "notifications.delivery": {
    type: "enum",
    default: "instant",
    scopes: ["user"],
    ...OWNED,
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.delivery",
      description: "setting.notifications.delivery.description",
    },
    keywords: ["digest", "summary", "instant"],
    page: "notifications",
    group: "delivery",
    order: 2,
    ui: {
      ...UI,
      options: [
        { id: "instant", i18n: "setting.option.notifications.delivery.instant" },
        { id: "digest", i18n: "setting.option.notifications.delivery.digest" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  // Match Day (plan ai-full-scope §16): the member's own opt-in to live goal and full-time
  // alerts for their teams (off until they turn it on; read by match-notices.ts).
  "notifications.match.liveAlerts": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.match.liveAlerts",
      description: "setting.notifications.match.liveAlerts.description",
    },
    keywords: ["match", "goal", "live", "score", "alerts"],
    page: "notifications",
    group: "match",
    order: 1,
    surfaces: ["mobile"],
  },
  "notifications.digestAt": {
    type: "time",
    default: "18:00",
    scopes: ["user"],
    ...OWNED,
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.digestAt",
      description: "setting.notifications.digestAt.description",
    },
    keywords: ["digest", "summary", "time"],
    page: "notifications",
    group: "delivery",
    order: 3,
    ui: UI,
    surfaces: ["console", "mobile"],
  },
  // Weekly digest (spec 057 V.42): the academy-local day and hour the staff + family digest goes
  // out (reports/weekly-digest.ts reads them; the hour's minutes are ignored, the cron is hourly).
  "notifications.weeklyDigest.day": {
    type: "enum",
    default: "sun",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.weeklyDigest.day",
      description: "setting.notifications.weeklyDigest.day.description",
    },
    keywords: ["weekly", "digest", "summary", "week ahead"],
    page: "notifications",
    group: "weeklyDigest",
    order: 1,
    ui: {
      options: [
        { id: "off", i18n: "setting.option.weeklyDigest.off" },
        ...(["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const).map((d) => ({
          id: d,
          i18n: `setting.option.weekday.${d}`,
        })),
      ],
    },
    surfaces: ["console"],
  },
  "notifications.weeklyDigest.at": {
    type: "time",
    default: "18:00",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.weeklyDigest.at",
      description: "setting.notifications.weeklyDigest.at.description",
    },
    keywords: ["weekly", "digest", "time"],
    page: "notifications",
    group: "weeklyDigest",
    order: 2,
    surfaces: ["console"],
  },
  // The staff digest's "assessments due" line (C10): a placement counts as due when it has no
  // assessment in this many days. 0 leaves the line out.
  "notifications.weeklyDigest.assessEveryDays": {
    type: "integer",
    default: 42,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 365 ? null : "Choose 0 to 365",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.weeklyDigest.assessEveryDays",
      description: "setting.notifications.weeklyDigest.assessEveryDays.description",
    },
    keywords: ["weekly", "digest", "assessment", "due", "player card"],
    page: "notifications",
    group: "weeklyDigest",
    order: 3,
    ui: { min: 0, max: 365, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
  // FOLLOWUP-B (launch session, 2026-11-11): governs ONLY the mandatory account / billing kinds in
  // `QUIET_HOURS_GOVERNED_KINDS` (domain notification-policy.ts). Off: they wait for the member's
  // quiet hours to end (deferred, never dropped). Safeguarding, emergency, pickup, medical-alert
  // and security kinds are never held by any setting. Read by core.ts `deliverIntent`.
  "notifications.urgentAccountIgnoresQuietHours": {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.urgentAccountIgnoresQuietHours",
      description: "setting.notifications.urgentAccountIgnoresQuietHours.description",
    },
    keywords: ["quiet hours", "night", "failed payment", "billing", "account", "urgent"],
    page: "notifications",
    group: "urgentNotices",
    order: 1,
    surfaces: ["console"],
  },
  // NS11: family invites also go by SMS / WhatsApp, each only once the academy turns it on and the
  // channel is set up here (SMS: the academy's verified provider; WhatsApp: Academorix's number).
  "notifications.familyInvites.sms": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.familyInvites.sms",
      description: "setting.notifications.familyInvites.sms.description",
    },
    keywords: ["invite", "family", "guardian", "sms", "text"],
    page: "notifications",
    group: "familyInvites",
    order: 1,
    surfaces: ["console"],
  },
  "notifications.familyInvites.whatsapp": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.familyInvites.whatsapp",
      description: "setting.notifications.familyInvites.whatsapp.description",
    },
    keywords: ["invite", "family", "guardian", "whatsapp"],
    page: "notifications",
    group: "familyInvites",
    order: 2,
    surfaces: ["console"],
  },
  "notifications.providers.sms.unifonic.credentials": {
    type: "string",
    default: null,
    scopes: ["tenant"],
    permission: SECRET_EDIT,
    sensitivity: "secret",
    i18n: {
      label: "setting.notifications.smsCredentials.unifonic",
      description: "setting.notifications.smsCredentials.description",
    },
    keywords: ["sms", "unifonic", "provider"],
    page: "messaging",
    group: "sms",
    order: 1,
    ui: { customPage: "smsProvider" },
    surfaces: ["console"],
  },
  "notifications.providers.sms.twilio.credentials": {
    type: "string",
    default: null,
    scopes: ["tenant"],
    permission: SECRET_EDIT,
    sensitivity: "secret",
    i18n: {
      label: "setting.notifications.smsCredentials.twilio",
      description: "setting.notifications.smsCredentials.description",
    },
    keywords: ["sms", "twilio", "provider"],
    page: "messaging",
    group: "sms",
    order: 2,
    ui: { customPage: "smsProvider" },
    surfaces: ["console"],
  },
  // How long a delivery may stay claimed (`sending`) before the reaper settles it (ACA-1157; a
  // policy choice is a setting). Ops only, no academy override: it decides when a safeguarding
  // alert the provider never saw goes back to the queue.
  "notifications.sending.stuckMinutes": {
    type: "integer",
    default: DEFAULT_SENDING_STUCK_MINUTES,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) &&
      Number(v) >= SENDING_STUCK_MINUTES_RANGE.min &&
      Number(v) <= SENDING_STUCK_MINUTES_RANGE.max
        ? null
        : "Choose 5 to 30 minutes",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.sending.stuckMinutes",
      description: "setting.notifications.sending.stuckMinutes.description",
    },
    keywords: ["sending", "stuck", "interrupted", "delivery", "retry", "alert"],
    page: "platform",
    group: "delivery",
    order: 1,
    ui: {
      min: SENDING_STUCK_MINUTES_RANGE.min,
      max: SENDING_STUCK_MINUTES_RANGE.max,
      unit: "setting.unit.minutes",
    },
    surfaces: ["console"],
  },
  // ACA-2242: the dispatch lanes' pace (rate-limits.ts). Operator settings for the whole platform:
  // sends at once per dispatcher run, and each provider's sends per second (defaults from each
  // provider's published limit; SES and Twilio depend on the account, Unifonic publishes none).
  "notifications.dispatch.concurrency": {
    type: "integer",
    default: 20,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 50 ? null : "Choose 1 to 50",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.dispatch.concurrency",
      description: "setting.notifications.dispatch.concurrency.description",
    },
    keywords: ["dispatch", "concurrency", "delivery", "bulk"],
    page: "platform",
    group: "deliveryLimits",
    order: 1,
    ui: { min: 1, max: 50 },
    surfaces: ["console"],
  },
  "notifications.dispatch.perSecond.resend": {
    type: "integer",
    default: 10,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 1000 ? null : "Choose 1 to 1000",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.dispatch.perSecond.resend",
      description: "setting.notifications.dispatch.perSecond.description",
    },
    keywords: ["rate", "limit", "provider", "email", "resend"],
    page: "platform",
    group: "deliveryLimits",
    order: 2,
    ui: { min: 1, max: 1000 },
    surfaces: ["console"],
  },
  "notifications.dispatch.perSecond.ses": {
    type: "integer",
    default: 14,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 1000 ? null : "Choose 1 to 1000",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.dispatch.perSecond.ses",
      description: "setting.notifications.dispatch.perSecond.description",
    },
    keywords: ["rate", "limit", "provider", "email", "ses"],
    page: "platform",
    group: "deliveryLimits",
    order: 3,
    ui: { min: 1, max: 1000 },
    surfaces: ["console"],
  },
  "notifications.dispatch.perSecond.expo": {
    type: "integer",
    default: 600,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 6000 ? null : "Choose 1 to 6000",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.dispatch.perSecond.expo",
      description: "setting.notifications.dispatch.perSecond.description",
    },
    keywords: ["rate", "limit", "provider", "push", "expo"],
    page: "platform",
    group: "deliveryLimits",
    order: 4,
    ui: { min: 1, max: 6000 },
    surfaces: ["console"],
  },
  "notifications.dispatch.perSecond.twilio": {
    type: "integer",
    default: 10,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 1000 ? null : "Choose 1 to 1000",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.dispatch.perSecond.twilio",
      description: "setting.notifications.dispatch.perSecond.description",
    },
    keywords: ["rate", "limit", "provider", "sms", "twilio"],
    page: "platform",
    group: "deliveryLimits",
    order: 5,
    ui: { min: 1, max: 1000 },
    surfaces: ["console"],
  },
  "notifications.dispatch.perSecond.unifonic": {
    type: "integer",
    default: 10,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 1000 ? null : "Choose 1 to 1000",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.dispatch.perSecond.unifonic",
      description: "setting.notifications.dispatch.perSecond.description",
    },
    keywords: ["rate", "limit", "provider", "sms", "unifonic"],
    page: "platform",
    group: "deliveryLimits",
    order: 6,
    ui: { min: 1, max: 1000 },
    surfaces: ["console"],
  },
  "notifications.dispatch.perSecond.whatsapp": {
    type: "integer",
    default: 80,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 1000 ? null : "Choose 1 to 1000",
    sensitivity: "public",
    i18n: {
      label: "setting.notifications.dispatch.perSecond.whatsapp",
      description: "setting.notifications.dispatch.perSecond.description",
    },
    keywords: ["rate", "limit", "provider", "whatsapp"],
    page: "platform",
    group: "deliveryLimits",
    order: 7,
    ui: { min: 1, max: 1000 },
    surfaces: ["console"],
  },
});
