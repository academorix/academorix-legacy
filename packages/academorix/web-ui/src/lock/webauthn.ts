import type { PasskeyAssertion, PasskeyRequestOptions } from "@academorix/api";

/*
 * One passkey assertion in the browser, for the step-up on the existing session (the lock screen's
 * Unlock, Ops's "Confirm it's you"). The server's options in, the assertion out, both as the JSON
 * shapes of WebAuthn Level 3 (base64url fields). The page's own AbortSignal goes to the browser,
 * so leaving the screen, switching to a code or our own timer closes the browser's sheet: nothing
 * is left open to time out by itself.
 */

/** base64url (no padding) → bytes. */
export function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** bytes → base64url (no padding). */
export function bytesToB64url(buf: ArrayBuffer | ArrayBufferView): string {
  const bytes =
    buf instanceof ArrayBuffer
      ? new Uint8Array(buf)
      : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const TRANSPORTS: readonly AuthenticatorTransport[] = ["ble", "hybrid", "internal", "nfc", "usb"];
const knownTransports = (list: readonly string[] | undefined): AuthenticatorTransport[] =>
  (list ?? []).flatMap((t) => TRANSPORTS.filter((known) => known === t));

const VERIFICATION: readonly UserVerificationRequirement[] = [
  "discouraged",
  "preferred",
  "required",
];

/** The server's options → what `navigator.credentials.get` takes. */
export function requestOptionsFromJSON(
  o: PasskeyRequestOptions,
): PublicKeyCredentialRequestOptions {
  return {
    challenge: b64urlToBytes(o.challenge),
    ...(o.rpId ? { rpId: o.rpId } : {}),
    ...(typeof o.timeout === "number" ? { timeout: o.timeout } : {}),
    userVerification: VERIFICATION.find((v) => v === o.userVerification) ?? "preferred",
    allowCredentials: (o.allowCredentials ?? []).map((c) => ({
      id: b64urlToBytes(c.id),
      type: "public-key",
      ...(c.transports?.length ? { transports: knownTransports(c.transports) } : {}),
    })),
  };
}

/** The structural parts of a PublicKeyCredential this file reads (a fake in tests has them too). */
export interface AssertionCredentialLike {
  id: string;
  type: string;
  rawId: ArrayBuffer;
  authenticatorAttachment?: string | null;
  response: {
    clientDataJSON: ArrayBuffer;
    authenticatorData?: ArrayBuffer;
    signature?: ArrayBuffer;
    userHandle?: ArrayBuffer | null;
  };
}

function isAssertionCredential(c: unknown): c is AssertionCredentialLike {
  if (c === null || typeof c !== "object") return false;
  const response: unknown = Reflect.get(c, "response");
  return (
    Reflect.get(c, "type") === "public-key" &&
    typeof Reflect.get(c, "id") === "string" &&
    response !== null &&
    typeof response === "object" &&
    Reflect.get(response, "signature") instanceof ArrayBuffer &&
    Reflect.get(response, "authenticatorData") instanceof ArrayBuffer &&
    Reflect.get(response, "clientDataJSON") instanceof ArrayBuffer
  );
}

/** The browser's credential → the JSON the server verifies. Null when it is not an assertion. */
export function assertionToJSON(c: unknown): PasskeyAssertion | null {
  if (!isAssertionCredential(c)) return null;
  const r = c.response;
  if (!r.authenticatorData || !r.signature) return null;
  const attachment = c.authenticatorAttachment;
  return {
    id: c.id,
    rawId: bytesToB64url(c.rawId),
    type: "public-key",
    ...(attachment === "platform" || attachment === "cross-platform"
      ? { authenticatorAttachment: attachment }
      : {}),
    response: {
      clientDataJSON: bytesToB64url(r.clientDataJSON),
      authenticatorData: bytesToB64url(r.authenticatorData),
      signature: bytesToB64url(r.signature),
      ...(r.userHandle ? { userHandle: bytesToB64url(r.userHandle) } : {}),
    },
  };
}

/** The part of `navigator.credentials` this file calls (injected in tests). */
export interface CredentialsLike {
  get(options: CredentialRequestOptions): Promise<unknown>;
}

/** A DOMException-like error, so callers map it like the browser's own. */
export class PasskeyCeremonyError extends Error {
  override readonly name: "NotAllowedError" | "NotSupportedError" | "NotFoundError";
  constructor(name: "NotAllowedError" | "NotSupportedError" | "NotFoundError") {
    super(name);
    this.name = name;
  }
}

/**
 * One assertion. Rejects with the browser's own error (NotAllowedError when the person closed the
 * sheet or it timed out, AbortError when `signal` fired), or a PasskeyCeremonyError: NotFoundError
 * when the server named no passkey this account could use (an empty `allowCredentials`, the one
 * "no matching credential" the page can see before the browser's sheet; ACA-2707).
 */
export async function getPasskeyAssertion(
  options: PasskeyRequestOptions,
  signal: AbortSignal,
  credentials: CredentialsLike | null = typeof navigator !== "undefined" && navigator.credentials
    ? navigator.credentials
    : null,
): Promise<PasskeyAssertion> {
  if (!credentials) throw new PasskeyCeremonyError("NotSupportedError");
  if (Array.isArray(options.allowCredentials) && options.allowCredentials.length === 0)
    throw new PasskeyCeremonyError("NotFoundError");
  signal.throwIfAborted();
  const credential = await credentials.get({
    publicKey: requestOptionsFromJSON(options),
    signal,
  });
  const json = assertionToJSON(credential);
  if (!json) throw new PasskeyCeremonyError("NotAllowedError");
  return json;
}

/** Whether this page may run a passkey ceremony at all (WebAuthn present, a secure context). */
export function passkeysUsableHere(
  w: { PublicKeyCredential?: unknown; isSecureContext?: boolean } | undefined = typeof window !==
  "undefined"
    ? window
    : undefined,
): boolean {
  return !!w && typeof w.PublicKeyCredential !== "undefined" && w.isSecureContext === true;
}
