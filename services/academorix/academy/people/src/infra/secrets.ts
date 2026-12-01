// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * The unsubscribe link in CRM marketing mail to a lead (row 2.36). A lead has no account, so
 * the link is stateless: `<tenant id>.<lead id>.<HMAC-SHA256(tenant:lead), base64url>`, signed
 * with the application secret `LeadUnsubscribeSigningKey` (value set by a human per
 * environment). Local runs and tests use a fixed, obviously non-secret development key;
 * anywhere else an unset key signs nothing and the mail goes out with the "ask the academy"
 * line instead of a link. Following the link only withdraws marketing consent; it never shows
 * the lead's name or address.
 */
export const leadUnsubscribeSigningKey = secret("LeadUnsubscribeSigningKey");

/*
 * Proof for the client IP our own Workers forward (`platform/service-kit/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
