/*
 * Shopify webhooks are signed: the header X-Shopify-Hmac-Sha256 is the base64 of an HMAC SHA-256 of
 * the raw request body, keyed with the app's client secret. A request is believed only after this
 * check, on the exact bytes received (never on a re-serialised body).
 */
import { base64ToBytes, hmacKey } from "./bytes.ts";

export async function verifyWebhook(
  rawBody: ArrayBuffer | Uint8Array<ArrayBuffer>,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> {
  if (!signatureHeader || !secret) return false;
  const signature = base64ToBytes(signatureHeader.trim());
  // An HMAC SHA-256 is 32 bytes; anything else cannot match.
  if (!signature || signature.length !== 32) return false;
  return crypto.subtle.verify("HMAC", await hmacKey(secret), signature, rawBody);
}
