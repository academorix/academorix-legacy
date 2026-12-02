// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * Better Stack heartbeat for the delivery path (launch item). Every 5 minutes: ping only when the
 * notifications database answers AND nothing is stuck pending for more than 10 minutes:
 *
 *   deliveries        status 'queued', mode <> 'digest' (digests belong to the 15-minute digest
 *                     cron), send_at older than 10 min  → due, still unsent
 *                     status 'failed' with next_retry_at older than 10 min → retry due, not taken
 *                     status 'sending' with updated_at older than 10 min → a crashed send
 *   workflow_outbox   published_at IS NULL and created_at older than 10 min
 *
 * Unhealthy: no ping, one warning with counts only (never an id, recipient or tenant). The value
 * is the Encore secret `BetterStackHeartbeatNotifications`, set by a human in production only; unset =
 * the cron does nothing visible. Cross-academy counts use the policies' bypass clause, as
 * `ops-health.ts` does.
 */
export const betterStackHeartbeatNotifications = secret("BetterStackHeartbeatNotifications");

export const resendWebhookSecret = secret("ResendWebhookSecret");

export const resendApiKey = secret("ResendApiKey");

export const expoAccessToken = secret("ExpoAccessToken");

export const webPushVapidPrivateKey = secret("WebPushVapidPrivateKey");

export const sesAccessKeyId = secret("SesAccessKeyId");

export const sesSecretAccessKey = secret("SesSecretAccessKey");

export const providerCredentialKey = secret("ProviderCredentialKey");

export const unifonicAppSid = secret("UnifonicAppSid");

export const unifonicWebhookSecret = secret("UnifonicWebhookSecret");

export const twilioAccountSid = secret("TwilioAccountSid");

export const twilioAuthToken = secret("TwilioAuthToken");

export const twilioApiKeySid = secret("TwilioApiKeySid");

export const twilioApiKeySecret = secret("TwilioApiKeySecret");

export const phoneHashKey = secret("PhoneHashKey");

export const whatsAppAccessToken = secret("WhatsAppAccessToken");

export const whatsAppAppSecret = secret("WhatsAppAppSecret");

export const whatsAppWebhookVerifyToken = secret("WhatsAppWebhookVerifyToken");

export const whatsAppAssistantAccessToken = secret("WhatsAppAssistantAccessToken");
