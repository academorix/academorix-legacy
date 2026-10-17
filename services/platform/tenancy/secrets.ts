import { secret } from "encore.dev/config";
import { readAppSecret } from "../../lib/secrets";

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
  const v = readAppSecret(seedKeySecret);
  return v && v.length >= 24 ? v : undefined;
}

/**
 * Cloudflare for SaaS (custom domains, ADR-0014 §7): an API token scoped to Custom Hostnames on
 * the zone that fronts academy custom domains, and that zone's id. Both unset → custom hostnames
 * aren't registered at the edge (local, tests, an environment without the zone).
 */
const cloudflareApiTokenSecret = secret("CloudflareApiToken");
const cloudflareZoneIdSecret = secret("CloudflareZoneId");

export function cloudflareSaas(): { token: string; zoneId: string } | undefined {
  const token = readAppSecret(cloudflareApiTokenSecret);
  const zoneId = readAppSecret(cloudflareZoneIdSecret);
  return token && zoneId ? { token, zoneId } : undefined;
}
