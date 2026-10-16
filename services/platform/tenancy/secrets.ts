import { secret } from "encore.dev/config";

/*
 * Application secrets — names only. A human sets each value per environment (Infisical
 * `/services/backend` → `tools/scripts/secrets/sync-to-encore.sh`). Never in a file, test,
 * fixture, log or chat. Tests run with none of them set.
 */

/**
 * The key `POST /ops/seed-demo` / `POST /ops/reset-demo` require in `X-Seed-Key`
 * (tenancy/demo-ops.ts) — one value per environment (dev / preview, staging). Production holds a
 * throw-away value only so Encore deploys: the endpoints answer not_found there whatever the key.
 */
const seedKeySecret = secret("SeedKey");

/** The key, or undefined when unset or too short to be a real key (then nothing matches). */
export function seedKey(): string | undefined {
  try {
    const v = seedKeySecret();
    return v && v.length >= 24 ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The GA4 Measurement Protocol API secret (GA4 → Admin → Data streams → the web stream →
 * Measurement Protocol API secrets) for server-side `trial_activated` (tenancy/activation.ts).
 * Pair: `ga4MeasurementId` in lib/env-config.ts.
 */
const ga4ApiSecret = secret("GA4MeasurementApiSecret");

/** The Measurement Protocol API secret, or undefined when unset (then nothing is sent). */
export function ga4MeasurementApiSecret(): string | undefined {
  try {
    return ga4ApiSecret() || undefined;
  } catch {
    return undefined;
  }
}
