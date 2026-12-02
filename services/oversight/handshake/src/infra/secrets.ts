// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * The handshake key. `InspectionHandshakeSecret` is set by the owner per environment at deploy time
 * (agents never set it; apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md). It keys the 8-digit code and the
 * HMAC of the licence contact's one-time code. Read only through `readAppSecret()`, which is always
 * unset under `encore test`: tests and local runs use a fixed development key, never the real one.
 * Anywhere else an unset key refuses to make a code (fail closed).
 */
export const inspectionHandshakeSecret = secret("InspectionHandshakeSecret");
