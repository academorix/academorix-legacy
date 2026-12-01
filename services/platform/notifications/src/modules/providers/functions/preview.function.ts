import { createHash } from "node:crypto";

import {
  outboxTenant,
  recordOutbox,
  type OutboxMetadata,
} from "../../notifications/services/test-outbox.service";
import { ProviderError, type SmsProvider } from "../services/sms.service";
import type { WhatsAppProvider, WhatsAppSendInput } from "./whatsapp.function";
import { interactiveReplyIds, interactiveText } from "./whatsapp-interactive-message";

/*
 * The preview environment's fake senders (row 14.25; selected by services/platform/service-kit/provider-mode.ts,
 * never in staging or production). They wrap the real adapters — sender checks, webhook
 * signatures and parsing stay the production code — and replace only the network send: the
 * message is stored in the recorded inbox (`test_outbox`) under the academy it belongs to.
 *
 * The inbox id (`evt_…`) is the provider message id the delivery row keeps, so a replayed status
 * callback (apps/e2e/src/__tests__/preview) that names it finds that delivery, as a real one would.
 */

/** The academy a status-callback URL names (`…/webhooks/sms/:provider/:tenantId`). */
export function tenantOfCallback(url: string | null): string | null {
  const m = url ? /\/webhooks\/sms\/[^/]+\/([^/?#]+)/.exec(url) : null;
  return outboxTenant(m ? decodeURIComponent(m[1]!) : null);
}

/** Billable segments the way a provider counts them (GSM-7: 160 / 153; anything else 70 / 67). */
export function smsSegments(body: string): number {
  const gsm = [...body].every((c) => {
    const n = c.charCodeAt(0);
    return (n >= 32 && n <= 126) || c === "\n" || c === "\r";
  });
  const [single, multi] = gsm ? [160, 153] : [70, 67];
  return body.length <= single ? 1 : Math.ceil(body.length / multi);
}

/** A preview SMS provider: the real adapter, with `send` recorded and credentials always valid. */
export function previewSms(real: SmsProvider): SmsProvider {
  return {
    id: real.id,
    credentialFields: real.credentialFields,
    validateSender: (from) => real.validateSender(from),
    verifyWebhook: (req, creds) => real.verifyWebhook(req, creds),
    parseWebhook: (req) => real.parseWebhook(req),
    repliesToKeyword: (text) => real.repliesToKeyword(text),
    async verifyCredentials() {},
    async send(input) {
      const id = await recordOutbox(tenantOfCallback(input.statusCallbackUrl), {
        provider: real.id,
        channel: "sms",
        recipient: input.to,
        body: input.body,
        metadata: { from: input.from, idempotencyKey: input.idempotencyKey },
      }).catch(() => {
        throw new ProviderError("UNKNOWN", "outbox:unavailable");
      });
      return { providerMessageId: id, units: smsSegments(input.body) };
    },
  };
}

const whatsappText = (input: WhatsAppSendInput) => {
  const m = input.message;
  if (m.kind === "text") return m.body;
  if (m.kind === "interactive") return interactiveText(m.interactive);
  return m.params.join("\n");
};

const whatsappMetadata = (input: WhatsAppSendInput): OutboxMetadata => {
  const m = input.message;
  if (m.kind === "template")
    return {
      template: m.name,
      language: m.language,
      replyIds: (m.buttons ?? []).map((b) => b.payload).join(" "),
    };
  if (m.kind === "interactive")
    return {
      template: null,
      interactive: m.interactive.type,
      replyIds: interactiveReplyIds(m.interactive).join(" "),
    };
  return { template: null };
};

/** A preview WhatsApp sender: records the message; the academy comes from its callback data. */
export const previewWhatsApp: Pick<WhatsAppProvider, "send"> = {
  async send(input) {
    const id = await recordOutbox(outboxTenant(input.callbackData?.split(":")[0]), {
      provider: "whatsapp_cloud",
      channel: "whatsapp",
      recipient: input.to,
      body: whatsappText(input),
      metadata: whatsappMetadata(input),
    }).catch(() => {
      throw new ProviderError("UNKNOWN", "outbox:unavailable");
    });
    return { providerMessageId: id };
  },
};

/** A device set as an inbox recipient: a short hash, never a push token. */
export const pushRecipient = (tokens: readonly string[]) =>
  `push:${createHash("sha256").update(tokens.join()).digest("hex").slice(0, 12)}`;
