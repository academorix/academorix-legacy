import { createCipheriv, createDecipheriv, createHash, createHmac } from "node:crypto";

/*
 * The pure half of identity/session-ref.ts (no Encore import, so a plain unit test runs it): seal a
 * Better Auth session id into an opaque, stable handle under a secret, and open it again.
 * AES-256-GCM with a synthetic nonce (an HMAC of the id under a second derived key), so one id
 * always gives the same handle and a handle that was not made with this secret never opens.
 */

const PREFIX = "sr1.";
function keys(secret: string): { enc: Buffer; iv: Buffer } {
  const derive = (label: string) =>
    createHash("sha256").update(`academorix/session-ref/v1/${label}\u0000${secret}`).digest();
  return { enc: derive("enc"), iv: derive("iv") };
}

/** The opaque handle of a Better Auth session id, or null for no session. */
export function sealSessionRefWith(
  secret: string,
  sessionId: string | null | undefined,
): string | null {
  if (!sessionId) return null;
  const k = keys(secret);
  const nonce = createHmac("sha256", k.iv).update(sessionId).digest().subarray(0, 12);
  const cipher = createCipheriv("aes-256-gcm", k.enc, nonce);
  const body = Buffer.concat([cipher.update(sessionId, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([nonce, body, cipher.getAuthTag()]).toString("base64url");
}

/** The Better Auth session id inside a handle, or null when it is absent or does not open. */
export function openSessionRefWith(secret: string, ref: string | null | undefined): string | null {
  if (!ref || !ref.startsWith(PREFIX)) return null;
  try {
    const raw = Buffer.from(ref.slice(PREFIX.length), "base64url");
    if (raw.length < 12 + 1 + 16) return null;
    const k = keys(secret);
    const nonce = raw.subarray(0, 12);
    const tag = raw.subarray(raw.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", k.enc, nonce);
    decipher.setAuthTag(tag);
    const id = Buffer.concat([
      decipher.update(raw.subarray(12, raw.length - 16)),
      decipher.final(),
    ]).toString("utf8");
    // A sealed id always reseals to the same handle (the synthetic nonce): anything else was not ours.
    return sealSessionRefWith(secret, id) === ref ? id : null;
  } catch {
    return null;
  }
}
