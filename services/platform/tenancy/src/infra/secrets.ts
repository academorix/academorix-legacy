// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const stripeSecretKey = secret("StripeSecretKey");

export const stripeBillingWebhookSecret = secret("StripeBillingWebhookSecret");

export const contextDevApiKey = secret("ContextDevApiKey");

export const cloudflareApiToken = secret("CloudflareApiToken");

/**
 * The key `POST /ops/seed-demo` / `POST /ops/reset-demo` require in `X-Seed-Key`
 * (tenancy/demo-ops.ts) — one value per environment (dev / preview, staging). Production holds a
 * throw-away value only so Encore deploys: the endpoints answer not_found there whatever the key.
 */
export const seedKey = secret("SeedKey");

/*
 * Proof for the client IP our own Workers forward (`platform/service-kit/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
