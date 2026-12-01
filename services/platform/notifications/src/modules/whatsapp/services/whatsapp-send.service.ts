import type { EntityManager } from "@mikro-orm/postgresql";
import { readAppSecret } from "#lib/secrets";
import { error } from "encore.dev/log";

import { envConfig } from "#lib/env-config";
import {
  fakeProviders,
  PREVIEW_ACCOUNTS,
  PREVIEW_SIGNING,
  assertFakesAllowed,
} from "#lib/provider-mode";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import type { SendOutcome } from "../../notifications/services/channels.service";
import { ProviderError } from "../../providers/services/sms.service";
import { textSuppressed } from "../../notifications/services/text-suppressions.service";
import {
  WINDOW_CLOSED,
  whatsappSender,
  type WhatsAppCredentials,
  type WhatsAppMessage,
} from "../../providers/functions/whatsapp.function";
import {
  whatsAppAccessToken as accessToken,
  whatsAppAppSecret as appSecret,
  whatsAppWebhookVerifyToken as verifyToken,
} from "../../../infra/secrets";

/*
 * WhatsApp (owner approved the channel; S.70): Academorix's managed WhatsApp Business number on
 * Meta's Cloud API, used by notification intents (core.ts), digests and CRM lead messages.
 *
 * Application secrets — names only; a human sets each value per environment with
 * `encore secret set --type <dev|prod> <Name>`; never in a file, test, log or chat:
 *   WhatsAppAccessToken         a System User access token with whatsapp_business_messaging
 *   WhatsAppAppSecret           the Meta app's secret (verifies X-Hub-Signature-256 on webhooks)
 *   WhatsAppWebhookVerifyToken  any random string, also typed into Meta's webhook setup
 * Config (public): `envConfig().whatsapp` — the Phone Number ID and the approved template.
 * Missing any of them ⇒ the channel reports unavailable (preferences, shouldDeliver) and
 * `whatsappMissing()` names what to set.
 *
 * Consent works as for SMS: the recipient's preferences (transactional), the marketing ledger
 * (marketing — the second layer in shouldDeliver), the CRM's contact blocker (lead messages),
 * and a STOP from the number stops every WhatsApp message from that academy until START.
 * Only SHA-256 hashes of numbers are stored (`whatsapp_contacts`).
 *
 *   Webhooks (statuses, inbound STOP / START, the GET handshake): whatsapp.ts.
 */

/** The webhook handshake token (undefined when not set). */
export const webhookVerifyToken = () => readAppSecret(verifyToken);

/**
 * The Meta app secret (undefined when not set). One app, one signed webhook: the assistant's own
 * sender (ACA-2733, whatsapp-interactive.ts) verifies with the same secret.
 */
export const whatsappAppSecret = () => readAppSecret(appSecret);

/** The customer-service window: a free-form message is allowed this long after the person wrote. */
export const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;

let testCreds: WhatsAppCredentials | null | undefined;
/** Tests only: pretend WhatsApp is configured (or not). `undefined` restores the real config. */
export function setWhatsAppForTests(c: WhatsAppCredentials | null | undefined) {
  if (c !== undefined) assertFakesAllowed("setWhatsAppForTests");
  testCreds = c;
}

/**
 * A preview's fake WhatsApp account (services/platform/service-kit/provider-mode.ts): sends are recorded
 * (providers/preview.ts) and webhooks verify against the fixed preview app secret.
 */
const PREVIEW_CREDS: WhatsAppCredentials = {
  accessToken: PREVIEW_ACCOUNTS.whatsappAccessToken,
  appSecret: PREVIEW_SIGNING.whatsappAppSecret,
  phoneNumberId: PREVIEW_ACCOUNTS.whatsappPhoneNumberId,
};

export function whatsappCredentials(): WhatsAppCredentials | null {
  if (testCreds !== undefined) return testCreds;
  if (fakeProviders()) return PREVIEW_CREDS;
  const phoneNumberId = envConfig().whatsapp.phoneNumberId;
  const token = readAppSecret(accessToken);
  const app = whatsappAppSecret();
  return phoneNumberId && token && app
    ? { accessToken: token, appSecret: app, phoneNumberId }
    : null;
}

export const whatsappAvailable = () => whatsappCredentials() !== null;

/** What an admin / operator must set before WhatsApp works here (names only). */
export function whatsappMissing(): string[] {
  if (whatsappAvailable()) return [];
  return [
    ...(envConfig().whatsapp.phoneNumberId ? [] : ["WhatsApp phone number id (env-config)"]),
    ...(readAppSecret(accessToken) ? [] : ["WhatsAppAccessToken"]),
    ...(readAppSecret(appSecret) ? [] : ["WhatsAppAppSecret"]),
  ];
}

/** The approved template language for a locale (the first configured language otherwise). */
export function templateLanguage(locale: string | null | undefined): string {
  const langs = envConfig().whatsapp.templateLanguages;
  const l = (locale ?? "").slice(0, 2);
  return langs.includes(l) ? l : (langs[0] ?? "en");
}

const START_KEYWORDS = ["start", "unstop", "ابدأ", "بدء", "старт"];
export const isStartKeyword = (t: string) =>
  START_KEYWORDS.includes(
    t
      .trim()
      .toLowerCase()
      .replace(/[.!؟?]+$/u, ""),
  );

const notConfigured = (): SendOutcome => ({
  status: "failed",
  error: `not configured: set ${whatsappMissing().join(", ")}`,
});

/**
 * One WhatsApp message to `to` for this academy (inside withTenant): a session text when the
 * person wrote within 24 h, else the approved template ({{1}} academy, {{2}} the text). A STOP
 * from the number skips it. Returns the outcome and the hash of the number.
 */
export async function sendWhatsApp(
  em: EntityManager,
  input: {
    to: string;
    text: string;
    academyName: string;
    locale: string | null;
    callbackData: string | null;
  },
  now = new Date(),
): Promise<{ outcome: SendOutcome; toHash: string }> {
  const toHash = sha256Hex(input.to);
  // The suppression list first (ACA-2203): a STOP outlives the erasure of whoever held the number.
  if (await textSuppressed(em, "whatsapp", input.to))
    return { outcome: { status: "skipped", error: "recipient replied STOP on WhatsApp" }, toHash };
  const creds = whatsappCredentials();
  if (!creds) {
    error("whatsapp not sent: not configured in this environment", {
      missing: whatsappMissing(),
    });
    return { outcome: notConfigured(), toHash };
  }
  const [contact] = await em.execute<{ last_inbound_at: Date | null; opted_out_at: Date | null }[]>(
    `SELECT last_inbound_at, opted_out_at FROM whatsapp_contacts
      WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [toHash],
  );
  if (contact?.opted_out_at)
    return { outcome: { status: "skipped", error: "recipient replied STOP on WhatsApp" }, toHash };
  const template: WhatsAppMessage = {
    kind: "template",
    name: envConfig().whatsapp.templateName,
    language: templateLanguage(input.locale),
    params: [input.academyName, input.text],
  };
  const inWindow =
    contact?.last_inbound_at != null &&
    now.getTime() - new Date(contact.last_inbound_at).getTime() < SESSION_WINDOW_MS;
  const send = (message: WhatsAppMessage) =>
    whatsappSender().send({ to: input.to, message, callbackData: input.callbackData }, creds);
  try {
    let r: { providerMessageId: string };
    try {
      r = await send(inWindow ? { kind: "text", body: input.text } : template);
    } catch (e) {
      // The window closed between our record and Meta's: fall back to the template once.
      if (inWindow && e instanceof ProviderError && e.providerCode === WINDOW_CLOSED)
        r = await send(template);
      else throw e;
    }
    await em.execute(
      `INSERT INTO whatsapp_contacts (tenant_id, to_hash, last_outbound_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?)
       ON CONFLICT (tenant_id, to_hash) DO UPDATE SET last_outbound_at = EXCLUDED.last_outbound_at`,
      [toHash, now.toISOString()],
    );
    return { outcome: { status: "sent", providerRef: r.providerMessageId }, toHash };
  } catch (e) {
    if (!(e instanceof ProviderError))
      return { outcome: { status: "failed", error: "whatsapp:error" }, toHash };
    if (e.code === "AUTH")
      error("whatsapp refused Academorix's access token", { code: e.providerCode });
    return {
      outcome: {
        status: e.code === "RECIPIENT_INVALID" ? "bounced" : "failed",
        error: e.providerCode,
      },
      toHash,
    };
  }
}

/** `${tenantId}:${deliveryId}` — what a status webhook routes by. */
export const callbackDataFor = (tenantId: string, deliveryId: string | null) =>
  deliveryId ? `${tenantId}:${deliveryId}` : tenantId;
