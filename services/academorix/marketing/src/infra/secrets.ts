// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const metaConversionsApiToken = secret("MetaConversionsApiToken");

export const ga4MeasurementProtocolSecret = secret("Ga4MeasurementProtocolSecret");

export const googleAdsDeveloperToken = secret("GoogleAdsDeveloperToken");

export const googleAdsOAuthClientSecret = secret("GoogleAdsOAuthClientSecret");

export const googleAdsRefreshToken = secret("GoogleAdsRefreshToken");

/*
 * Short-link codes (backlog 11.7): `<8 random base62 chars><6-char HMAC of them, base64url>`.
 * The signature lets the public resolver reject a guessed or mistyped code before any database
 * read; the row behind a valid code can still expire or be revoked. The key is the application
 * secret `ShortLinkSigningKey`, value set by a human per environment. Local runs and tests use
 * a fixed, obviously non-secret development key; anywhere else an unset key refuses to sign.
 */
export const shortLinkSigningKey = secret("ShortLinkSigningKey");

export const sitesFormSigningKey = secret("SitesFormSigningKey");

export const turnstileSecretKey = secret("TurnstileSecretKey");

export const turnstileSiteKey = secret("TurnstileSiteKey");

export const sitesRevalidateToken = secret("SitesRevalidateToken");

export const sitesFormsToken = secret("SitesFormsToken");

/** Twenty API key (Twenty › Settings › APIs & Webhooks). Name only; a human sets the value. */
export const twentyApiKey = secret("TwentyApiKey");

/**
 * Twenty's origin, e.g. https://crm.academorix.com. Configuration rather than a credential, kept
 * as an Encore secret because services read no process environment (platform/service-kit/env-config.ts).
 */
export const twentyBaseUrl = secret("TwentyBaseUrl");

/*
 * Proof for the client IP our own Workers forward (`platform/service-kit/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");

export const metaAdsAppSecret = secret("MetaAdsAppSecret");

export const metaAdsTokenEncryptionKey = secret("MetaAdsTokenEncryptionKey");
