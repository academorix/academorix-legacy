import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../platform/service-kit/secrets";

/*
 * The handshake key. `InspectionHandshakeSecret` is set by the owner per environment at deploy time
 * (agents never set it; apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md). It keys the 8-digit code and the
 * HMAC of the licence contact's one-time code. Read only through `readAppSecret()`, which is always
 * unset under `encore test`: tests and local runs use a fixed development key, never the real one.
 * Anywhere else an unset key refuses to make a code (fail closed).
 */
const inspectionHandshakeSecret = secret("InspectionHandshakeSecret");

const LOCAL_KEY = "academorix-local-inspection-handshake-key";

export function handshakeKey(): Buffer {
  const v = readAppSecret(inspectionHandshakeSecret);
  if (v) return Buffer.from(v, "utf8");
  const env = appMeta().environment;
  if (env.cloud === "local" || env.type === "test") return Buffer.from(LOCAL_KEY, "utf8");
  throw new Error("InspectionHandshakeSecret is not set for this environment");
}
