// Academorix file contract:
// Purpose: Names of the support service's Encore secrets (Intercom identity secret, Chatwoot validation token, Slack ops webhook); values are read only through readAppSecret.
// Boundary: what secrets.service declares and nothing the rest of the support_chat module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { secret } from "encore.dev/config";
import { readAppSecret } from "../../../../../../lib/secrets";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <local|dev|prod> IntercomIdentitySecret
 *   encore secret set --type <local|dev|prod> ChatwootIdentityValidationToken
 * Never in a file, test, fixture, log or chat. Tests run with none set.
 */

/** Intercom Messenger API secret for JWT signing (Intercom › Settings › Authentication › Messenger API Secret). */
const intercomIdentitySecret = secret("IntercomIdentitySecret");

/** The secret, or undefined when it is not set (local / test): no hash, so no Messenger. */
export function intercomSecret(): string | undefined {
  return readAppSecret(intercomIdentitySecret);
}

/**
 * Chatwoot identity validation token: the website inbox's HMAC token (Chatwoot › Settings › Inboxes ›
 * <website inbox> › Configuration › Identity validation). The server signs the member's identifier
 * with it (`identifier_hash`), so a browser can never claim to be another member.
 */
const chatwootIdentityValidationToken = secret("ChatwootIdentityValidationToken");

/** The token, or undefined when it is not set (local / test): no hash, so no Chatwoot widget. */
export function chatwootSecret(): string | undefined {
  return readAppSecret(chatwootIdentityValidationToken);
}

/**
 * Slack incoming-webhook URL for ops lifecycle posts (row 20.41, `ops-slack.ts`). Unset = no posts
 * (local / test / any environment the owner leaves blank).
 */
const slackOpsWebhookSecret = secret("SlackOpsWebhook");

export function slackOpsWebhook(): string | undefined {
  return readAppSecret(slackOpsWebhookSecret);
}

/*
 * Ops → Releases "Live now" (ACA-2433, `ops-releases-live.ts`): read-only store and deploy
 * credentials, read server-side only and never returned, logged or sent to a client. Unset = that
 * source shows "not connected".
 */

/**
 * App Store Connect API key (App Store Connect › Users and Access › Integrations › Team Keys, role
 * "Developer" or narrower), as JSON: `{ "issuerId": "…", "keyId": "…", "privateKey": "<.p8 PEM>" }`.
 */
const appStoreConnectApiKeySecret = secret("AppStoreConnectApiKey");

export function appStoreConnectKey(): string | undefined {
  return readAppSecret(appStoreConnectApiKeySecret);
}

/**
 * Google Play service account key, the JSON file Google Cloud issues (`client_email`,
 * `private_key`, …); the account is invited in Play Console with "View app information" only.
 */
const playServiceAccountKeySecret = secret("PlayServiceAccountKey");

export function playServiceAccountKey(): string | undefined {
  return readAppSecret(playServiceAccountKeySecret);
}

/** Cloudflare API token with "Account › Workers Scripts › Read" on the Academorix account only. */
const cloudflareWorkersReadTokenSecret = secret("CloudflareWorkersReadToken");

export function cloudflareWorkersReadToken(): string | undefined {
  return readAppSecret(cloudflareWorkersReadTokenSecret);
}

/** The Expo robot token push already uses (notifications `ExpoAccessToken`); here it reads EAS Update. */
const expoAccessTokenSecret = secret("ExpoAccessToken");

export function expoReadToken(): string | undefined {
  return readAppSecret(expoAccessTokenSecret);
}
