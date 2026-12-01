// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * Proof for the client IP our own Workers forward (`platform/service-kit/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");

export const footbarClientSecret = secret("FootbarClientSecret");

export const footbarTokenEncryptionKey = secret("FootbarTokenEncryptionKey");

export const footbarWebhookPathToken = secret("FootbarWebhookPathToken");
