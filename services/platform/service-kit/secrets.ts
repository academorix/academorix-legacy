import { appMeta } from "encore.dev";

import { presentSecret } from "./secret-sentinel";

export { presentSecret, UNSET_SECRET } from "./secret-sentinel";

/*
 * The one way services/ reads an Encore `secret(…)`: the value, or undefined when it is unset —
 * and ALWAYS undefined under `encore test`. Tests never call a real provider: secrets a developer
 * set for the Local environment (Stripe test keys, Resend, Twilio, …) are ignored, so every
 * provider takes its fake / dev-key path. `encore run` is unchanged and still reads them.
 * A test that needs a real-provider code path injects it explicitly, never through ambient secrets.
 * `platform/service-kit/__tests__/secrets.test.ts` fails when a file calls a declared secret directly instead of through here.
 *
 * "Unset" includes the reserved value `unset` (ACA-2736, lib/secret-sentinel.ts): a secret whose
 * feature is off holds that exact text in staging and production and reads as missing, like empty.
 */

/**
 * The secret's value, or undefined when unset (empty or the exact reserved `"unset"`), unreadable,
 * or running under `encore test`. Never logs the value.
 */
export function readAppSecret(s: () => string): string | undefined {
  if (appMeta().environment.type === "test") return undefined;
  try {
    return presentSecret(s());
  } catch {
    return undefined;
  }
}
