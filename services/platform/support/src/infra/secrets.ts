// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const opsBootstrapOperators = secret("OpsBootstrapOperators");

/** Intercom Messenger API secret for JWT signing (Intercom › Settings › Authentication › Messenger API Secret). */
export const intercomIdentitySecret = secret("IntercomIdentitySecret");

/**
 * Chatwoot identity validation token: the website inbox's HMAC token (Chatwoot › Settings › Inboxes ›
 * <website inbox> › Configuration › Identity validation). The server signs the member's identifier
 * with it (`identifier_hash`), so a browser can never claim to be another member.
 */
export const chatwootIdentityValidationToken = secret("ChatwootIdentityValidationToken");

/**
 * Slack incoming-webhook URL for ops lifecycle posts (row 20.41, `ops-slack.ts`). Unset = no posts
 * (local / test / any environment the owner leaves blank).
 */
export const slackOpsWebhook = secret("SlackOpsWebhook");

/**
 * App Store Connect API key (App Store Connect › Users and Access › Integrations › Team Keys, role
 * "Developer" or narrower), as JSON: `{ "issuerId": "…", "keyId": "…", "privateKey": "<.p8 PEM>" }`.
 */
export const appStoreConnectApiKey = secret("AppStoreConnectApiKey");

/**
 * Google Play service account key, the JSON file Google Cloud issues (`client_email`,
 * `private_key`, …); the account is invited in Play Console with "View app information" only.
 */
export const playServiceAccountKey = secret("PlayServiceAccountKey");

/** Cloudflare API token with "Account › Workers Scripts › Read" on the Academorix account only. */
export const cloudflareWorkersReadToken = secret("CloudflareWorkersReadToken");

/** The Expo robot token push already uses (notifications `ExpoAccessToken`); here it reads EAS Update. */
export const expoAccessToken = secret("ExpoAccessToken");
