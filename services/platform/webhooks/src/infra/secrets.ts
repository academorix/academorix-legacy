// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * Application secret — name only. A human sets the value per environment:
 *   encore secret set --type <development|production> WebhookSecretKeyring
 * Format `<kid>:<base64 32 bytes>[,…]`; it seals each endpoint's signing secret at rest.
 * Local / test use the development keyring, so tests need no secret.
 */
export const webhookSecretKeyring = secret("WebhookSecretKeyring");
