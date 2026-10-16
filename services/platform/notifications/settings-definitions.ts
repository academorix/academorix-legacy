import {
  defaultMatrix,
  defaultPreference,
  NOTIFICATION_CATEGORIES,
  SMS_PROVIDERS,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Notifications' academy settings as `notifications.*` keys — spec 049's Definitions File (data
 * and pure validators only). The values live in the Settings Service; `./settings.ts` reads and
 * writes them.
 *
 *   notifications.defaults             the academy's notification defaults (console Settings →
 *                                      Notifications): matrix, delivery modes, quiet hours,
 *                                      digest time, time zone. A member's own preferences stay
 *                                      in notifications' `preferences` table (a per-academy,
 *                                      per-child matrix of delivery facts, not a setting).
 *   notifications.smsCredentials.<p>   an academy's own SMS provider credentials (BYO), one
 *                                      `secret` key per provider: write-only, sealed under the
 *                                      academy's data key; a JSON object of the provider's
 *                                      credential fields. Clients see only "set on <date> by
 *                                      <name>".
 *
 * Every key is `operatorOnly`: the editors are notifications' own endpoints (`PATCH
 * /notifications/admin/settings` with `notifications.settings.edit`; `PUT
 * /notifications/admin/providers/sms/credentials` with `settings.tenant.edit`, which also puts
 * the channel back to "unverified"), each with its own validation and audit, writing through
 * the settings service's system paths; the generic `PUT /settings/values` stays closed to
 * academy members.
 */

const OWNED = {
  scopes: ["tenant"],
  operatorOnly: true,
  permission: { tenant: "settings.tenant.edit" },
  page: "notifications",
  surfaces: ["console"],
} as const;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const base = defaultPreference("usr_default");

/** The product defaults an academy starts from (the same object `defaultsFrom(null)` builds). */
export const NOTIFICATION_DEFAULTS = {
  matrix: defaultMatrix(),
  mode: base.mode,
  quietHours: base.quietHours,
  digestAt: base.digestAt,
  timezone: base.timezone,
};

const credentialKey = (provider: string) => `notifications.smsCredentials.${provider}`;

const credentialDefs = Object.fromEntries(
  SMS_PROVIDERS.map((provider) => [
    credentialKey(provider),
    {
      type: "string" as const,
      default: null,
      ...OWNED,
      sensitivity: "secret" as const,
      i18n: { label: `setting.notifications.smsCredentials.${provider}` },
      group: "sms",
      order: 10,
      // The credential fields are provider-specific; the endpoint validates them against the
      // provider's registry before sealing. Here: a JSON object of non-empty strings.
      validate: (v: unknown) => {
        try {
          const o = JSON.parse(String(v)) as unknown;
          return isObj(o) && Object.values(o).every((x) => typeof x === "string" && x.length > 0)
            ? null
            : "must be a JSON object of credential fields";
        } catch {
          return "must be a JSON object of credential fields";
        }
      },
    },
  ]),
);

export const smsCredentialKey = credentialKey;

export default defineSettings("notifications", {
  "notifications.defaults": {
    type: "json",
    default: NOTIFICATION_DEFAULTS,
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "setting.notifications.defaults" },
    group: "defaults",
    order: 1,
    validate: (v) =>
      isObj(v) &&
      isObj(v.matrix) &&
      isObj(v.mode) &&
      isObj(v.quietHours) &&
      typeof v.digestAt === "string" &&
      typeof v.timezone === "string" &&
      NOTIFICATION_CATEGORIES.every((c) => isObj((v.matrix as Record<string, unknown>)[c]))
        ? null
        : "needs a matrix for every category, modes, quiet hours, a digest time and a time zone",
  },
  ...credentialDefs,
});
