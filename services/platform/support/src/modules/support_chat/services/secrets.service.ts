// Academorix file contract:
// Purpose: Names of the support service's Encore secrets (Slack ops webhook, the Ops release-read credentials); values are read only through readAppSecret.
// Boundary: what secrets.service declares and nothing the rest of the support_chat module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { readAppSecret } from "#lib/secrets";
import {
  appStoreConnectApiKey as appStoreConnectApiKeySecret,
  cloudflareWorkersReadToken as cloudflareWorkersReadTokenSecret,
  expoAccessToken as expoAccessTokenSecret,
  playServiceAccountKey as playServiceAccountKeySecret,
  slackOpsWebhook as slackOpsWebhookSecret,
} from "../../../infra/secrets";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <local|dev|prod> <Name>
 * Never in a file, test, fixture, log or chat. Tests run with none set.
 */

export function slackOpsWebhook(): string | undefined {
  return readAppSecret(slackOpsWebhookSecret);
}

/*
 * Ops → Releases "Live now" (ACA-2433, `ops-releases-live.ts`): read-only store and deploy
 * credentials, read server-side only and never returned, logged or sent to a client. Unset = that
 * source shows "not connected".
 */

export function appStoreConnectKey(): string | undefined {
  return readAppSecret(appStoreConnectApiKeySecret);
}

export function playServiceAccountKey(): string | undefined {
  return readAppSecret(playServiceAccountKeySecret);
}

export function cloudflareWorkersReadToken(): string | undefined {
  return readAppSecret(cloudflareWorkersReadTokenSecret);
}

export function expoReadToken(): string | undefined {
  return readAppSecret(expoAccessTokenSecret);
}
