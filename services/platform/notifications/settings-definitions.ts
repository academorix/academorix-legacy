import type { SmsProviderId } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * notifications' settings (spec 049 Definitions File — data only; the Settings Service's
 * registry and `pnpm settings:gen` import it). The academy's own SMS provider credentials (BYO
 * model, spec 048 7.2) are `secret` keys: sealed under the academy's data key by settings,
 * written by the SMS provider page (`sms-api.ts`, its custom page), and readable in plaintext by
 * this module only (`sms-config.ts`). One key per provider; the value is the provider's
 * credential fields as a JSON object string.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

/** The Setting Key holding an academy's credentials for `provider`. */
export const smsCredentialsKey = (provider: SmsProviderId) =>
  `notifications.providers.sms.${provider}.credentials`;

export default defineSettings("notifications", {
  "notifications.providers.sms.unifonic.credentials": {
    type: "string",
    default: null,
    scopes: ["tenant"],
    permission: EDIT,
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
    permission: EDIT,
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
});
