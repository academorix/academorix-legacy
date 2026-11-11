import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/*
 * Spec 057 §4.3 (V.7): the rules of the Reply-To verification — pure, no Encore primitive.
 * The store and endpoints are reply-to-store.ts / reply-to.ts.
 */

/** How long a mailed code works. */
export const CODE_TTL_MINUTES = 15;
/** Wrong codes allowed against one code; after that a new code is needed. */
export const MAX_ATTEMPTS = 5;
/** The wait between two codes asked for by hand. */
export const RESEND_WAIT_SECONDS = 60;
/** Codes one academy can have mailed in an hour, whatever the address. */
export const MAX_SENDS_PER_HOUR = 5;

const HOUR_MS = 60 * 60_000;

export interface ReplyToRow {
  address: string;
  status: "pending" | "verified";
  code_hash: string | null;
  code_salt: string | null;
  expires_at: Date | null;
  attempts: number;
  last_sent_at: Date | null;
  sends_window_start: Date | null;
  sends_in_window: number;
  verified_at: Date | null;
}

export type ReplyToStatus = "none" | "pending" | "verified";

export interface ReplyToState {
  status: ReplyToStatus;
  /** A code is out for this address and can still be entered. */
  codeUsable: boolean;
  codeSentAt: Date | null;
  codeExpiresAt: Date | null;
  attemptsLeft: number;
  /** When "Send a new code" works again; null = now. */
  resendAvailableAt: Date | null;
  verifiedAt: Date | null;
}

const at = (d: Date | null) => (d ? new Date(d) : null);

/** Codes already mailed in the running hour. */
export function sendsInWindow(row: ReplyToRow | null, now: Date): number {
  const start = at(row?.sends_window_start ?? null);
  return row && start && now.getTime() - start.getTime() < HOUR_MS ? row.sends_in_window : 0;
}

/** When the next code may be mailed (the 60 s wait and the hourly cap); null = now. */
export function nextSendAt(row: ReplyToRow | null, now: Date): Date | null {
  if (!row) return null;
  const waits: number[] = [];
  const last = at(row.last_sent_at);
  if (last) waits.push(last.getTime() + RESEND_WAIT_SECONDS * 1000);
  const start = at(row.sends_window_start);
  if (start && sendsInWindow(row, now) >= MAX_SENDS_PER_HOUR) waits.push(start.getTime() + HOUR_MS);
  const until = Math.max(0, ...waits);
  return until > now.getTime() ? new Date(until) : null;
}

/**
 * Where the academy's Reply-To stands: `setting` is the sanitised `branding.email.replyTo`
 * (null = none), `row` the stored verification. Only a row for the same address counts.
 */
export function replyToState(
  setting: string | null,
  row: ReplyToRow | null,
  now: Date,
): ReplyToState {
  const none: ReplyToState = {
    status: "none",
    codeUsable: false,
    codeSentAt: null,
    codeExpiresAt: null,
    attemptsLeft: 0,
    resendAvailableAt: null,
    verifiedAt: null,
  };
  if (!setting) return none;
  const mine = row && row.address === setting ? row : null;
  if (mine?.status === "verified")
    return { ...none, status: "verified", verifiedAt: at(mine.verified_at) };
  const expires = at(mine?.expires_at ?? null);
  const attemptsLeft = mine ? Math.max(0, MAX_ATTEMPTS - mine.attempts) : 0;
  const codeUsable =
    !!mine?.code_hash && !!expires && expires.getTime() > now.getTime() && attemptsLeft > 0;
  return {
    status: "pending",
    codeUsable,
    codeSentAt: mine?.code_hash ? at(mine.last_sent_at) : null,
    codeExpiresAt: codeUsable ? expires : null,
    attemptsLeft: codeUsable ? attemptsLeft : 0,
    // The cap is the academy's, so it holds across an address change too.
    resendAvailableAt: nextSendAt(row, now),
    verifiedAt: null,
  };
}

/** The verified Reply-To: the setting, only when the stored row verified that same address. */
export function verifiedReplyTo(
  setting: string | null,
  row: Pick<ReplyToRow, "address" | "status"> | null,
): string | null {
  return setting && row?.status === "verified" && row.address === setting ? setting : null;
}

export interface IssuedCode {
  /** Six digits — a credential: mailed, never stored or logged. */
  code: string;
  salt: string;
  hash: string;
}

export const hashCode = (salt: string, code: string) =>
  createHash("sha256").update(`${salt}:${code}`).digest("hex");

export function newCode(): IssuedCode {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");
  return { code, salt, hash: hashCode(salt, code) };
}

/** A typed code with spaces and dashes removed, or null when it isn't six digits. */
export function normaliseCode(raw: string | null | undefined): string | null {
  const v = (raw ?? "").replace(/[\s-]/g, "");
  return /^\d{6}$/.test(v) ? v : null;
}

/** Constant-time check of a typed code against the stored salt + hash. */
export function codeMatches(
  row: Pick<ReplyToRow, "code_hash" | "code_salt">,
  code: string,
): boolean {
  if (!row.code_hash || !row.code_salt) return false;
  const a = Buffer.from(hashCode(row.code_salt, code), "hex");
  const b = Buffer.from(row.code_hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
