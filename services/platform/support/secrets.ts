import { secret } from "encore.dev/config";
import { readAppSecret } from "../../lib/secrets";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <local|dev|prod> IntercomIdentitySecret
 * Never in a file, test, fixture, log or chat. Tests run with none set.
 */

/** Intercom Messenger API secret for JWT signing (Intercom › Settings › Authentication › Messenger API Secret). */
const intercomIdentitySecret = secret("IntercomIdentitySecret");

/** The secret, or undefined when it is not set (local / test): no hash, so no Messenger. */
export function intercomSecret(): string | undefined {
  return readAppSecret(intercomIdentitySecret);
}

/**
 * Slack incoming-webhook URL for ops lifecycle posts (row 20.41, `ops-slack.ts`). Unset = no posts
 * (local / test / any environment the owner leaves blank).
 */
const slackOpsWebhookSecret = secret("SlackOpsWebhook");

export function slackOpsWebhook(): string | undefined {
  return readAppSecret(slackOpsWebhookSecret);
}
