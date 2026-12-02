import { readAppSecret } from "#lib/secrets";
import { seedKey as seedKeySecret } from "../../../infra/secrets";

/*
 * Application secrets — names only. A human sets each value per environment (Infisical
 * `/services/backend` → `packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh`). Never in a file, test,
 * fixture, log or chat. Tests run with none of them set.
 */

/** The key, or undefined when unset or too short to be a real key (then nothing matches). */
export function seedKey(): string | undefined {
  const v = readAppSecret(seedKeySecret);
  return v && v.length >= 24 ? v : undefined;
}
