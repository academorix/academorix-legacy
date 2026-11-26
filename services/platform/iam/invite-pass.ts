import { createHash, randomBytes, randomInt } from "node:crypto";

/*
 * The staff invite link, read once (ACA-2144, owner decision 23 Nov). Pure helpers: no database,
 * no Encore, so they are unit-tested on their own (invite-pass.test.ts).
 *
 *   code     the invite email carries `/i/K7QM-4XPA` on the console host: 8 Crockford base32
 *            characters (no I, L, O or U, so nothing reads as another character), the dash for
 *            display only. Only its SHA-256 is stored. Single-use: the first exchange spends it.
 *   marker   what the exchange hands back instead: an httpOnly, Secure, SameSite=Lax cookie on the
 *            API host, short-lived, so the invite never rides in a URL, the history, `?next=` or
 *            script-readable storage. `<tenant id>.<random>`: the tenant part only picks the
 *            academy whose invites are searched (RLS-bound); only the random part's hash is stored.
 *
 * Neither the code nor the marker is ever logged, audited or echoed in a body.
 */

/** Crockford base32: digits and letters without I, L, O and U. */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 8;

/** A new invite code (8 characters, 40 bits, from the CSPRNG). */
export function newInviteCode(): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

/** `K7QM4XPA` → `K7QM-4XPA` (the dash is display only). */
export const displayInviteCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

/**
 * A typed or pasted code in its stored form, or null. Case, dashes and spaces are ignored, and
 * the characters Crockford reads as others are mapped (O → 0, I and L → 1).
 */
export function normaliseInviteCode(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || raw.length > 32) return null;
  const s = raw.trim().toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (s.length !== CODE_LENGTH) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  return s;
}

/** The long invite token's shape (`<tenant id>.<random>`), as iam/invites.ts makes it. */
const TOKEN = /^ten_[0-9a-z]{26}\.[\w-]{16,128}$/;
export const isInviteToken = (raw: unknown): raw is string =>
  typeof raw === "string" && TOKEN.test(raw);

export const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** The stored form of a code: its hash, namespaced so it can never equal a token's hash. */
export const codeHash = (code: string): string => sha256(`invite-code:${code}`);

/** The pending-invite cookie. `__Host-`: Secure, Path=/, no Domain (this API host only). */
export const INVITE_COOKIE = "__Host-academorix-invite";

/** How long an opened invite stays pending in this browser (capped by the invite's expiry). */
export const MARKER_TTL_SECONDS = 60 * 60;

export interface InviteMarker {
  /** The academy whose invites are searched (`ten_…`). */
  tenantId: string;
  /** The full cookie value; only its hash is stored. */
  value: string;
}

/** A new marker for an invite of `tenantId`. */
export function newMarker(tenantId: string): InviteMarker {
  return { tenantId, value: `${tenantId}.${randomBytes(32).toString("base64url")}` };
}

const MARKER = /^(ten_[0-9a-z]{26})\.([\w-]{43})$/;

/** The marker in a `Cookie` header, or null (absent, malformed or doubled). */
export function markerFromCookie(header: string | null | undefined): InviteMarker | null {
  if (!header) return null;
  const values = header
    .split(";")
    .map((p) => p.trim())
    .filter((p) => p.startsWith(`${INVITE_COOKIE}=`))
    .map((p) => p.slice(INVITE_COOKIE.length + 1));
  // Two copies (one planted by a sibling host) are refused rather than guessed between.
  if (values.length !== 1) return null;
  const m = MARKER.exec(values[0]!);
  return m ? { tenantId: m[1]!, value: values[0]! } : null;
}

/** The `Set-Cookie` that stores a marker for `maxAgeSeconds` (at least 1). */
export function markerCookie(marker: InviteMarker, maxAgeSeconds: number): string {
  const age = Math.max(1, Math.floor(maxAgeSeconds));
  return `${INVITE_COOKIE}=${marker.value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
}

/** The `Set-Cookie` that removes the marker. */
export const clearedMarkerCookie = `${INVITE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** Seconds the marker lives: the TTL, or less when the invite expires sooner. */
export function markerAge(expiresAt: Date, now: Date): number {
  const left = Math.floor((expiresAt.getTime() - now.getTime()) / 1000);
  return Math.max(1, Math.min(MARKER_TTL_SECONDS, left));
}
