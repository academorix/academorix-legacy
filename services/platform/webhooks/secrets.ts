import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../lib/secrets";

/*
 * Application secret — name only. A human sets the value per environment:
 *   encore secret set --type <development|production> WebhookSecretKeyring
 * Format `<kid>:<base64 32 bytes>[,…]`; it seals each endpoint's signing secret at rest.
 * Local / test use the development keyring, so tests need no secret.
 */
const webhookSecretKeyring = secret("WebhookSecretKeyring");

let ring: Keyring | null = null;
export function keyring(): Keyring {
  const env = appMeta().environment;
  ring ??= keyringFrom({
    value: readAppSecret(webhookSecretKeyring),
    allowDevKey: env.cloud === "local" || env.type === "test",
    name: "WebhookSecretKeyring",
  });
  return ring;
}
