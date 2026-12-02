import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import { appMeta } from "encore.dev";

import { fakeProviders } from "../../../../../../platform/service-kit/provider-mode";
import { readAppSecret } from "../../../../../../platform/service-kit/secrets";
import { oversightDeviceKeyEncryptionKey as sealKey } from "../../../infra/secrets";

/*
 * The keyring the inspectors' device keys are sealed under at rest (ACA-860). Application secret, name
 * only; a human sets the value per environment (Infisical `/services/backend` first, then
 * `packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh`), never in a file, test or log:
 *
 *   OversightDeviceKeyEncryptionKey   keyring `<kid>:<base64 32 bytes>[,…]`; the first key seals,
 *                                     every key opens, so a rotation adds a new first key and the old
 *                                     one is removed once no stored device key is sealed under it
 *                                     (at most 44 days: 30 days current, 14 days previous).
 *
 * Local runs, `encore test` and previews use the fixed development key (`readAppSecret` is always
 * undefined under `encore test`). Anywhere else an unset secret refuses to hand out a key: the
 * inspector app then keeps its outbox in memory only and says so, never in the clear.
 */

const devKeyAllowed = (): boolean => {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test" || fakeProviders();
};

let ring: Keyring | null = null;

/** The keyring, read once. Throws (nothing is cached) while the secret is unset outside local runs. */
export function deviceKeyKeyring(): Keyring {
  ring ??= keyringFrom({
    value: readAppSecret(sealKey),
    allowDevKey: devKeyAllowed(),
    name: "OversightDeviceKeyEncryptionKey",
  });
  return ring;
}
