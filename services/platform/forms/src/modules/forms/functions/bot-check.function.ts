// Academorix file contract:
// Purpose: bot check function, part of the forms module.
// Boundary: what bot-check.function declares and nothing the rest of the forms module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/*
 * The bot check on an academy website's forms (SITE-T35, ACA-1059; ADR 0021 amendment 2026-11-26).
 *
 * Policy is the tenant setting `sites.forms.botCheck` (./settings-definitions.ts):
 *
 * - `first-party` (the default): everything runs on our own hosts and no third party sees it.
 *   A hidden honeypot field that must stay empty; a challenge signed per render and per host
 *   (HMAC over host, issue time, nonce and difficulty) that is refused when it was filled too
 *   fast, has expired or was used before; a small proof of work the page solves in the browser
 *   (SHA-256 with leading zero bits); and the per-network and per-host rate limits below.
 * - `turnstile`: an opt-in residency exception. Cloudflare Turnstile replaces the proof of work,
 *   on form pages only (the page policy in `apps/sites/renderer/src/functions/security-headers.function.mjs` adds Cloudflare's
 *   challenge origin there and nowhere else), and the form's notice names Cloudflare. The other
 *   first-party checks still run. The token and the visitor's IP go to Cloudflare's siteverify.
 *
 * Anything other than the two values reads as `first-party`: an unknown or missing value never
 * sends a visitor's data to a third party. Every failure answers one reason code; no reason
 * carries what the visitor typed, and nothing here logs.
 */

export const BOT_CHECK_SETTING = "sites.forms.botCheck";
export const BOT_CHECK_MODES = ["first-party", "turnstile"] as const;
export type BotCheckMode = (typeof BOT_CHECK_MODES)[number];
export const DEFAULT_BOT_CHECK: BotCheckMode = "first-party";

/** The setting's value as a mode; anything unknown is the residency-safe default. */
export function botCheckMode(value: unknown): BotCheckMode {
  return value === "turnstile" ? "turnstile" : DEFAULT_BOT_CHECK;
}

/** The first-party check's numbers. */
export const FIRST_PARTY_CHECK = {
  /** A person needs at least this long between the page render and the submit. */
  minFillMs: 3_000,
  /** A rendered form's challenge expires after this long (the page is `no-store`). */
  maxAgeMs: 2 * 60 * 60 * 1000,
  /** Leading zero bits of SHA-256(`<nonce>:<counter>`): about 65k hashes, well under a second. */
  difficulty: 16,
  /** Random bytes in a nonce. */
  nonceBytes: 16,
  /** The longest counter a solution may send (decimal digits). */
  maxCounterDigits: 12,
} as const;

/** Rate limits taken before any check (`services/platform/service-kit/rate-limit.ts` rules). */
export const SITE_FORM_LIMITS = {
  /** Per visitor network (the sites Worker forwards the visitor's IP). */
  ip: { bucket: "site-form-ip", max: 5, windowMs: 10 * 60 * 1000 },
  /** Per academy site host, all visitors together. */
  host: { bucket: "site-form-host", max: 60, windowMs: 60 * 60 * 1000 },
} as const;

/** What the rendered form carries in hidden fields. */
export interface FormChallenge {
  host: string;
  /** Epoch ms at render. */
  issuedAt: number;
  nonce: string;
  difficulty: number;
  /** base64url HMAC-SHA256 over the four fields above. */
  signature: string;
}

export type BotCheckReason =
  | "rate_limited"
  | "honeypot"
  | "challenge"
  | "host"
  | "too_fast"
  | "expired"
  | "replayed"
  | "work"
  | "turnstile";

export type BotCheckVerdict = { ok: true } | { ok: false; reason: BotCheckReason };

const payload = (c: Omit<FormChallenge, "signature">): string =>
  ["site-form-v1", c.host.toLowerCase(), String(c.issuedAt), c.nonce, String(c.difficulty)].join(
    "\n",
  );

const sign = (key: string, c: Omit<FormChallenge, "signature">): string =>
  createHmac("sha256", key).update(payload(c)).digest("base64url");

/** A fresh challenge for one render of a form page on `host`. */
export function issueChallenge(
  key: string,
  host: string,
  now: number = Date.now(),
  nonce: string = randomBytes(FIRST_PARTY_CHECK.nonceBytes).toString("base64url"),
  difficulty: number = FIRST_PARTY_CHECK.difficulty,
): FormChallenge {
  const unsigned = { host: host.toLowerCase(), issuedAt: now, nonce, difficulty };
  return { ...unsigned, signature: sign(key, unsigned) };
}

/** True when the signature is ours for exactly these fields (constant time). */
export function challengeSigned(key: string, c: FormChallenge): boolean {
  if (typeof c.signature !== "string" || c.signature.length > 64) return false;
  const want = Buffer.from(sign(key, c));
  const got = Buffer.from(c.signature);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Leading zero bits of a hash. */
export function leadingZeroBits(hash: Uint8Array): number {
  let bits = 0;
  for (const byte of hash) {
    if (byte === 0) {
      bits += 8;
      continue;
    }
    return bits + Math.clz32(byte) - 24;
  }
  return bits;
}

const workHash = (nonce: string, counter: string) =>
  createHash("sha256").update(`${nonce}:${counter}`).digest();

/** True when `counter` solves the challenge's proof of work. */
export function workDone(c: Pick<FormChallenge, "nonce" | "difficulty">, counter: string): boolean {
  if (!new RegExp(`^\\d{1,${FIRST_PARTY_CHECK.maxCounterDigits}}$`).test(counter)) return false;
  return leadingZeroBits(workHash(c.nonce, counter)) >= c.difficulty;
}

/**
 * Solve a proof of work the way the page does (the browser runs the same loop with SubtleCrypto).
 * Used by tests and by the Worker's smoke check; null when `maxTries` runs out.
 */
export function solveWork(
  c: Pick<FormChallenge, "nonce" | "difficulty">,
  maxTries = 1 << 24,
): string | null {
  for (let i = 0; i < maxTries; i++) if (workDone(c, String(i))) return String(i);
  return null;
}

export interface BotCheckInput {
  mode: BotCheckMode;
  /** The signing key (an Encore `secret()` read by the caller; never logged). */
  key: string;
  /** The site host the request came to (from the Worker, never from the body). */
  host: string;
  challenge: FormChallenge;
  /** The honeypot field as posted; must be empty. */
  honeypot: string | undefined;
  /** `first-party`: the proof of work's counter. */
  work?: string;
  /** `turnstile`: the widget's token. */
  turnstileToken?: string;
  now?: number;
}

export interface BotCheckDeps {
  /** Takes the rate limits; false when the visitor or the host is over one. */
  withinLimits(): Promise<boolean>;
  /** Marks a nonce used for `ttlMs`; false when it was already used. */
  claimNonce(nonce: string, ttlMs: number): Promise<boolean>;
  /** `turnstile` only: Cloudflare's siteverify for this token and the visitor's IP. */
  verifyTurnstile?(token: string): Promise<boolean>;
}

const fail = (reason: BotCheckReason): BotCheckVerdict => ({ ok: false, reason });

/**
 * Run the academy's bot check on one form submission. The order is fixed: the limits, then the
 * cheap local checks, then the proof of work or Turnstile, with the nonce claimed just before
 * the answer (a post refused by a local check never burns its nonce). With `turnstile` and no verifier the answer is a refusal
 * (fail closed), never a silent pass.
 */
export async function checkFormSubmission(
  input: BotCheckInput,
  deps: BotCheckDeps,
): Promise<BotCheckVerdict> {
  const now = input.now ?? Date.now();
  const c = input.challenge;
  if (!(await deps.withinLimits())) return fail("rate_limited");
  if (input.honeypot !== undefined && input.honeypot !== "") return fail("honeypot");
  if (
    !c ||
    typeof c.nonce !== "string" ||
    !Number.isSafeInteger(c.issuedAt) ||
    !Number.isInteger(c.difficulty) ||
    c.difficulty < FIRST_PARTY_CHECK.difficulty ||
    c.difficulty > 32 ||
    !challengeSigned(input.key, c)
  )
    return fail("challenge");
  if (c.host !== input.host.toLowerCase()) return fail("host");
  const age = now - c.issuedAt;
  if (age < FIRST_PARTY_CHECK.minFillMs) return fail("too_fast");
  if (age > FIRST_PARTY_CHECK.maxAgeMs) return fail("expired");

  if (input.mode === "turnstile") {
    const token = input.turnstileToken;
    if (!token || token.length > 2048 || !deps.verifyTurnstile) return fail("turnstile");
    if (!(await deps.claimNonce(c.nonce, FIRST_PARTY_CHECK.maxAgeMs))) return fail("replayed");
    return (await deps.verifyTurnstile(token)) ? { ok: true } : fail("turnstile");
  }

  if (!input.work || !workDone(c, input.work)) return fail("work");
  if (!(await deps.claimNonce(c.nonce, FIRST_PARTY_CHECK.maxAgeMs))) return fail("replayed");
  return { ok: true };
}

/** What a form page needs for the academy's mode (the renderer and the page policy read it). */
export interface BotCheckPagePlan {
  /** Third-party origins the form page loads; empty in `first-party`. */
  thirdPartyOrigins: readonly string[];
  /** The notice under the form names Cloudflare as the one who runs the check. */
  noticeNamesCloudflare: boolean;
  /** Personal data goes to a third party (the visitor's IP and browser signals, to Cloudflare's global network). */
  sentToThirdParty: boolean;
}

export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export function botCheckPagePlan(mode: BotCheckMode): BotCheckPagePlan {
  return mode === "turnstile"
    ? { thirdPartyOrigins: [TURNSTILE_ORIGIN], noticeNamesCloudflare: true, sentToThirdParty: true }
    : { thirdPartyOrigins: [], noticeNamesCloudflare: false, sentToThirdParty: false };
}
