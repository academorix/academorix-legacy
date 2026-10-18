import {
  DEFAULT_QUIET_HOURS,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  defaultMatrix,
  isLockedCell,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Notification preferences (spec 057 V.23) as spec 049 keys: data and pure validators only (the
 * Settings Service's registry and `pnpm settings:gen` import it). Every key is rendered by the
 * hand-written "notifications" page.
 *
 * The values are still stored and read by this service (`PUT /notifications/preferences`,
 * `PUT /notifications/settings`), which keeps the mandatory-kind locks and quiet-hours bypass.
 * `operatorOnly` closes the generic `PUT /settings/values` path so a value can't be written where
 * nothing reads it. shortcut: two stores until the notifications store moves into the Settings
 * Service; drop operatorOnly then.
 */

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

export default defineSettings("notifications", {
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
});
