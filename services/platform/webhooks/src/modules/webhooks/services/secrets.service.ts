// Academorix file contract:
// Purpose: Declares the WebhookSecretKeyring secret name and reads it into the keyring that seals each endpoint's signing secret, allowing a development key only locally and in tests.
// Boundary: what secrets.service declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import { appMeta } from "encore.dev";

import { readAppSecret } from "#lib/secrets";
import { webhookSecretKeyring } from "../../../infra/secrets";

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
