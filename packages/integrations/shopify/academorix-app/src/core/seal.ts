/*
 * The connection's left proof, sealed (apps/academorix/docs/src/internal/integrations/connect-contract.md address 4, ACA-2625).
 *
 * Academorix hands the proof once a connection is approved; `POST /sites/connect/left` believes "the
 * shop left" only when it comes back. The app keeps no database, so the proof has to ride in two
 * places Shopify keeps for us: the app installation's metafield (read again for Leave) and the
 * app/uninstalled callback address (the only thing this Worker has when the app is uninstalled, as the
 * installation and its token are gone by then). Neither may hold it in the clear: the theme blocks read
 * that metafield, and an address ends up in request logs. So the Worker seals it with AES-GCM under a
 * key derived (HKDF-SHA-256) from the app's client secret, which never leaves this Worker, and binds
 * the seal to the connection's key and shop (the additional data), so a seal copied to another
 * connection does not open.
 */
import { base64ToBytes, bytesToBase64, utf8 } from "./bytes.ts";
import { SEAL_PATTERN, SECRET_PATTERN } from "./connect.ts";

const NONCE_BYTES = 12;
const SALT = "academorix-shopify-app";
const INFO = "academorix/sites/connect/left-proof-seal/v1";

/** The AES-GCM key for seals, derived from the client secret; usable only to seal and open. */
async function sealKey(apiSecret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", utf8(apiSecret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: utf8(SALT), info: utf8(INFO) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** What a seal is bound to: the connection's publishable key and shop address. */
const binding = (c: { key: string; shop: string }) => utf8(`${c.key}\n${c.shop}`);

const toBase64Url = (bytes: Uint8Array): string =>
  bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Seal a left proof for one connection. Throws on a value that is not a proof. */
export async function sealLeftProof(
  proof: string,
  apiSecret: string,
  c: { key: string; shop: string },
): Promise<string> {
  if (!SECRET_PATTERN.test(proof)) throw new Error("not a left proof");
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: binding(c) },
    await sealKey(apiSecret),
    utf8(proof),
  );
  const out = new Uint8Array(NONCE_BYTES + sealed.byteLength);
  out.set(nonce, 0);
  out.set(new Uint8Array(sealed), NONCE_BYTES);
  return toBase64Url(out);
}

/**
 * Open a sealed proof for the same connection: the proof, or null when the seal is malformed, was
 * made under another secret or for another connection, or was changed.
 */
export async function openLeftProof(
  sealed: unknown,
  apiSecret: string,
  c: { key: string; shop: string },
): Promise<string | null> {
  if (typeof sealed !== "string" || !SEAL_PATTERN.test(sealed)) return null;
  const bytes = base64ToBytes(sealed);
  if (!bytes || bytes.length <= NONCE_BYTES) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: bytes.slice(0, NONCE_BYTES),
        additionalData: binding(c),
      },
      await sealKey(apiSecret),
      bytes.slice(NONCE_BYTES),
    );
    const proof = new TextDecoder().decode(plain);
    return SECRET_PATTERN.test(proof) ? proof : null;
  } catch {
    return null;
  }
}
