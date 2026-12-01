// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * The QR token signature (D8): a token is `<rqr id>.<HMAC-SHA256(tenant:id), base64url>` — no
 * record id, no personal data; the row behind it can be revoked. The key is the application
 * secret `RecordQrSigningKey`, value set by a human per environment. Local runs and tests use a
 * fixed, obviously non-secret development key; anywhere else an unset key refuses to sign.
 */
export const recordQrSigningKey = secret("RecordQrSigningKey");
