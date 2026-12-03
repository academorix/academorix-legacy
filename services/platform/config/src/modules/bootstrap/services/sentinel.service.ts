import { error } from "encore.dev/log";

/*
 * Secret Sentinel (Requirement 7.2, Property 6): the last check before a config payload is
 * served. A string value shaped like a Stripe secret (`sk_…`, `rk_…`, `whsec_…`), or any key or
 * value equal to a declared secret's name, refuses the whole response (500) and logs the field
 * path — never the value. A partial leak is never served.
 *
 * DECLARED_SECRET_NAMES must list every `secret("…")` in services/ — `sentinel.test.ts` greps the
 * tree and fails when one is missing.
 */

export const DECLARED_SECRET_NAMES: readonly string[] = [
  "AnthropicApiKey",
  "AppleClientSecret",
  "AppleMessagesWebhookSecret",
  "AppleSignInKeyId",
  "AppleSignInPrivateKey",
  "AppleTeamId",
  "AppleWalletCertificate",
  "AppleWalletPassTypeId",
  "AppleWalletPrivateKey",
  "AppleWalletTeamId",
  "AppleWalletWwdrCertificate",
  "AppStoreConnectApiKey",
  "AssistantApprovalLinkKey",
  "BedrockApiKey",
  "BetterAuthApiKey",
  "BetterAuthSecret",
  "BetterStackHeartbeatAccountErase",
  "BetterStackHeartbeatCommerceRelay",
  "BetterStackHeartbeatEmergency",
  "BetterStackHeartbeatLatePickups",
  "BetterStackHeartbeatMedicalFlags",
  "BetterStackHeartbeatMessagingRetention",
  "BetterStackHeartbeatNotifications",
  "BetterStackHeartbeatPubsubCanary",
  "BetterStackHeartbeatReconcile",
  "BetterStackHeartbeatScheduler",
  "CalendarTokenEncryptionKey",
  "CloudflareApiToken",
  "CloudflareStream",
  "CloudflareWorkersReadToken",
  "ContextDevApiKey",
  "CronGatewayKey",
  "DemoAccountPassword",
  "DeployGuardToken",
  "DiditApiKey",
  "DiditKycWorkflowId",
  "DiditKybWorkflowId",
  "DiditWebhookSecret",
  "EdgeWorkerSharedSecret",
  "EsriApiKey",
  "ExpoAccessToken",
  "FootbarClientSecret",
  "FootbarTokenEncryptionKey",
  "FootbarWebhookPathToken",
  "Ga4MeasurementProtocolSecret",
  "GoogleAdsDeveloperToken",
  "GoogleAdsOAuthClientSecret",
  "GoogleAdsRefreshToken",
  "GoogleCalendarClientSecret",
  "GoogleClientSecret",
  "GoogleWalletIssuerId",
  "GoogleWalletPrivateKey",
  "GoogleWalletServiceAccountEmail",
  "InspectionHandshakeSecret",
  "LeadUnsubscribeSigningKey",
  "MetaAdsAppSecret",
  "MetaAdsTokenEncryptionKey",
  "MetaConversionsApiToken",
  "MicrosoftCalendarClientSecret",
  "MicrosoftClientSecret",
  "OAuthSigningKey",
  "OAuthSigningKeyPrevious",
  "OcrAwsAccessKeyId",
  "OcrAwsSecretAccessKey",
  "OpsBootstrapOperators",
  "OpsClaimSecret",
  "OversightDeviceKeyEncryptionKey",
  "PhoneHashKey",
  "PickupCodePepper",
  "PlayServiceAccountKey",
  "ProviderCredentialKey",
  "RecordQrSigningKey",
  "ResendApiKey",
  "ResendWebhookSecret",
  "SanityOpsToken",
  "ScanAwsAccessKeyId",
  "ScanAwsSecretAccessKey",
  "SeedKey",
  "SesAccessKeyId",
  "SesSecretAccessKey",
  "SettingsEnvelopeKey",
  "ShortLinkSigningKey",
  "SitesFormSigningKey",
  "SitesFormsToken",
  "SitesRevalidateToken",
  "SlackOpsWebhook",
  "SsoSecretKeyring",
  "StripeBillingWebhookSecret",
  "StripeConnectClientId",
  "StripeConnectWebhookSecret",
  "StripeSecretKey",
  "StripeTestConnectWebhookSecret",
  "StripeTestSecretKey",
  "StripeTestWebhookSecret",
  "StripeWebhookSecret",
  "TelegramAssistantBotToken",
  "TelegramAssistantWebhookSecret",
  "TurnstileSecretKey",
  "TurnstileSiteKey",
  "TwentyApiKey",
  "TwentyBaseUrl",
  "TwilioAccountSid",
  "TwilioApiKeySecret",
  "TwilioApiKeySid",
  "TwilioAuthToken",
  "TwilioVerifyServiceSid",
  "UaePassClientId",
  "UaePassClientSecret",
  "UnifonicAppSid",
  "UnifonicWebhookSecret",
  "VideoBucketAwsAccessKeyId",
  "VideoBucketAwsSecretAccessKey",
  "VideoWorkerCallbackSecret",
  "WebhookSecretKeyring",
  "WebPushVapidPrivateKey",
  "WhatsAppAccessToken",
  "WhatsAppAppSecret",
  "WhatsAppAssistantAccessToken",
  "WhatsAppWebhookVerifyToken",
  "ZatcaCredentialKey",
];

const SECRET_SHAPE = /^(sk|rk|whsec)_/;
const NAMES = new Set(DECLARED_SECRET_NAMES.map((n) => n.toLowerCase()));

export class SecretLeakError extends Error {
  constructor(readonly path: string) {
    super(`config payload refused: secret-shaped value at ${path}`);
    this.name = "SecretLeakError";
  }
}

/** The path of the first secret-shaped key or value, or null. */
export function findSecret(value: unknown, path = "$"): string | null {
  if (typeof value === "string")
    return SECRET_SHAPE.test(value.trim()) || NAMES.has(value.trim().toLowerCase()) ? path : null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findSecret(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const here = `${path}.${k}`;
      if (NAMES.has(k.toLowerCase())) return here;
      const hit = findSecret(v, here);
      if (hit) return hit;
    }
  }
  return null;
}

/** Throws SecretLeakError (after logging the field path only) when the payload holds a secret. */
export function assertNoSecret(payload: unknown): void {
  const path = findSecret(payload);
  if (!path) return;
  error("config sentinel tripped: payload refused", { field: path });
  throw new SecretLeakError(path);
}
