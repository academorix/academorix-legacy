// Academorix file contract:
// Purpose: Declares the WebhookSecretKeyring secret name and reads it into the keyring that seals each endpoint's signing secret, allowing a development key only locally and in tests.
// Boundary: what secrets.service declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../../../../../lib/secrets";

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
