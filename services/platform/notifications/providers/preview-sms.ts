import { createHash } from "node:crypto";

import type { SmsProviderId } from "@academorix/domain";

import { PREVIEW_VALUES } from "../../../lib/fakes/preview";
import type { SmsCredentials, SmsProvider } from "./sms";

/*
 * The `fake` SMS provider of a PR preview (docs/plans/provider-fakes.md): the real adapter's
 * credential fields, sender check, signature verification and webhook parsing — so a replayed
 * webhook walks the production code path — but `send` reaches no provider and `verifyCredentials`
 * accepts anything. Verification uses the preview's fixed test credentials, whatever the academy
 * stored. The recorded message itself is written by `sendSmsText` (it knows the academy).
 * Only `registry.ts` builds this, and only where `fakeProvidersSelected()`.
 */

export const previewSmsCredentials = (id: SmsProviderId): SmsCredentials =>
  id === "twilio"
    ? { accountSid: PREVIEW_VALUES.twilioAccountSid, authToken: PREVIEW_VALUES.twilioAuthToken }
    : {
        appSid: PREVIEW_VALUES.unifonicAppSid,
        webhookSecret: PREVIEW_VALUES.unifonicWebhookSecret,
      };

export function previewSms(real: SmsProvider): SmsProvider {
  const creds = previewSmsCredentials(real.id);
  return {
    ...real,
    async verifyCredentials() {},
    verifyWebhook: (req) => real.verifyWebhook(req, creds),
    async send(input) {
      const id = createHash("sha256").update(input.idempotencyKey).digest("hex").slice(0, 24);
      return {
        providerMessageId: `preview_${real.id}_${id}`,
        units: Math.ceil(input.body.length / 160) || 1,
      };
    },
  };
}
