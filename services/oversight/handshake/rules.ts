import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/*
 * The inspection handshake's pure rules (ACA-859, CTO ruling 26 Nov). No database, no clock, no secret
 * read here: the key and the time are passed in, so the tests run them with a fixed test key and never
 * with the real secret.
 *
 *   code           an HMAC-SHA256 of the handshake, the inspection id, a server nonce and a five-minute
 *                  window, keyed by `InspectionHandshakeSecret` (secret.ts); shown as 8 digits. The
 *                  inspector's phone shows it, the academy's person types it in their own app.
 *   public token   256 random bits, sent once, stored as SHA-256 only, single use, 10 minutes.
 *   contact code   6 random digits sent to the contact on the licence, stored as an HMAC under the same
 *                  key, 10 minutes, five wrong tries lock the handshake.
 *
 * Replaces the demonstration code of the Oversight demo (`demo-proofs.ts`: a keyless 32-bit mix of a
 * public mark), which no server code may import.
 */

export const CODE_WINDOW_SECONDS = 300;
export const CODE_DIGITS = 8;
export const HANDSHAKE_TTL_MS = 10 * 60_000;
export const CONTACT_CODE_TTL_MS = 10 * 60_000;
export const CONTACT_CODE_DIGITS = 6;
export const CONTACT_CODE_RETRY_SECONDS = 60;
/** Wrong tries before a handshake locks (the academy's app and the licence contact's code alike). */
export const MAX_ATTEMPTS = 5;

export const HANDSHAKE_PHASES = ["start", "close", "reveal"] as const;
export type HandshakePhase = (typeof HANDSHAKE_PHASES)[number];

/** Who stands for the academy (the Oversight contract's `AcademyPersonRole`). Adults only. */
export const REPRESENTATIVE_ROLES = [
  "owner",
  "manager",
  "coach",
  "reception",
  "security",
  "other",
] as const;
export type RepresentativeRole = (typeof REPRESENTATIVE_ROLES)[number];

export const CONTACT_LANGUAGES = ["en", "ar", "ru"] as const;
export type ContactLanguage = (typeof CONTACT_LANGUAGES)[number];

/** The Oversight roles that conduct a visit and so may begin a handshake. */
export const HANDSHAKE_ROLES: readonly string[] = ["inspector"];
/** The Oversight roles that keep the licence register's contact. */
export const LICENCE_CONTACT_ROLES: readonly string[] = ["head_of_licensing"];

export const isPhase = (v: unknown): v is HandshakePhase =>
  typeof v === "string" && (HANDSHAKE_PHASES as readonly string[]).includes(v);
export const isRepresentativeRole = (v: unknown): v is RepresentativeRole =>
  typeof v === "string" && (REPRESENTATIVE_ROLES as readonly string[]).includes(v);
export const isContactLanguage = (v: unknown): v is ContactLanguage =>
  typeof v === "string" && (CONTACT_LANGUAGES as readonly string[]).includes(v);

/** The digits of a typed code, Latin whatever script they were typed in; spaces and dashes ignored. */
export function normaliseCode(code: string): string {
  return code
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[\s-]/g, "");
}

/** The five-minute window a moment falls in. */
export const windowOf = (atMs: number): number => Math.floor(atMs / (CODE_WINDOW_SECONDS * 1000));

/** The first and the last moment of a window, as ISO strings. */
export function windowBounds(window: number): { validFrom: string; validUntil: string } {
  const from = window * CODE_WINDOW_SECONDS * 1000;
  return {
    validFrom: new Date(from).toISOString(),
    validUntil: new Date(from + CODE_WINDOW_SECONDS * 1000).toISOString(),
  };
}

export interface CodeSeed {
  handshakeId: string;
  inspectionId: string;
  nonce: string;
}

/** The 8 digits of a handshake for one window: HMAC-SHA256 under the server key, 48 bits mod 10^8. */
export function handshakeCodeFor(key: Buffer, seed: CodeSeed, window: number): string {
  const mac = createHmac("sha256", key)
    .update(
      `inspection-handshake:v1|${seed.handshakeId}|${seed.inspectionId}|${seed.nonce}|${window}`,
    )
    .digest();
  return String(mac.readUIntBE(0, 6) % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, "0");
}

/** Constant-time comparison of two strings of digits or hex. */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Whether a typed code is the handshake's code for this window or the one before it (a person reads it
 * as it changes). Anything but exactly eight digits is never a match.
 */
export function handshakeCodeMatches(
  key: Buffer,
  seed: CodeSeed,
  typed: string,
  nowMs: number,
): boolean {
  const digits = normaliseCode(typed);
  if (!/^\d{8}$/.test(digits)) return false;
  const w = windowOf(nowMs);
  // Both windows are always computed, so a match costs the same time as a miss.
  const current = sameSecret(digits, handshakeCodeFor(key, seed, w));
  const previous = sameSecret(digits, handshakeCodeFor(key, seed, w - 1));
  return current || previous;
}

/** A fresh server nonce (128 bits, hex). Never sent to a client. */
export const newNonce = (): string => randomBytes(16).toString("hex");

/** A fresh public token (256 bits, base64url). Sent once; only its SHA-256 is kept. */
export const newPublicToken = (): string => randomBytes(32).toString("base64url");

/** SHA-256 of a public token, hex: what the database keeps. */
export const tokenHashOf = (token: string): string =>
  createHash("sha256").update(token, "utf8").digest("hex");

/** Whether a string can be a public token at all (43 base64url characters). */
export const isTokenShape = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);

/** A fresh one-time code for the licence contact: six uniformly random digits. */
export const newContactCode = (): string =>
  String(randomInt(0, 10 ** CONTACT_CODE_DIGITS)).padStart(CONTACT_CODE_DIGITS, "0");

/** What is kept of a contact code: an HMAC under the server key, bound to its handshake. */
export const contactCodeHashOf = (key: Buffer, handshakeId: string, code: string): string =>
  createHmac("sha256", key)
    .update(`inspection-handshake-contact:v1|${handshakeId}|${code}`)
    .digest("hex");

/** A representative's name as given: trimmed, 1 to 80 characters, no control characters. */
export function representativeNameOf(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const name = v.replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > 80) return null;
  if ([...name].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return null;
  return name;
}

/** The academy as the authority's register names it: 1 to 64 characters of letters, digits, `_`, `-`, `.`. */
export const isAcademyRef = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(v);

/** An inspection id as the Oversight contract sends it: 1 to 64 characters of letters, digits, `_`, `-`. */
export const isInspectionId = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

/** A plausible email address (the provider checks the rest). */
export const isEmail = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/** `a•••@example.org`: what an official sees of a contact address. */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}
