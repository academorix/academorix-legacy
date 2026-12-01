import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { normalizeEmail } from "@academorix/identity";
import { ROLE_ONLY_HOLDERS } from "@academorix/iam";

/*
 * Change email (ACA-2771): the pure rules, no Encore and no storage, so every rule is unit-tested
 * directly. The endpoints are email-change.ts (the person's own change and the undo) and
 * email-change-proposal.ts (an owner or admin proposes a staff member's new address); the table is
 * migration 54.
 *
 * Threat model (stated before the code, HIGH):
 *   - a stolen session moves the account to the attacker's address, then resets the password there:
 *     the request needs a fresh second step; nothing changes until the code mailed to the NEW address
 *     is typed in the same account; the OLD address is told at once with a 7-day "This wasn't me" link
 *     that puts it back, ends every session and opens recovery; the address is held for those 7 days
 *     so nobody can take it and break the undo; every session's token is replaced and the account's
 *     trusted devices are forgotten on the change;
 *   - account enumeration through the new address: an address already on another account (or held
 *     for another account's undo) answers exactly like a free one, at the same time, and the other
 *     account's owner is told; no code is mailed and no code will ever confirm it;
 *   - a code mailed to a wrong or hostile address: it confirms only the pending change of the account
 *     that asked, from that account's own session (never a sign-in), and a proposal additionally needs
 *     the person's own fresh second step at the confirm;
 *   - guessing the code: six digits, five wrong tries spend the change, a per-account limit on asking
 *     and on confirming; stored only as an HMAC with the change's id in it (a leaked row is not a code);
 *   - an owner or admin setting someone's address silently: never; they propose, the staff member
 *     confirms from the new mailbox; only owners and admins of the WHOLE academy (a role-only
 *     permission, never a custom role, a single grant or an API key), an admin never an owner's;
 *   - tenant isolation: a proposal reaches only a staff member of the caller's active academy (anyone
 *     else is not found, the same answer as no such person); an academy withdraws only its own proposal;
 *   - an address an organization's single sign-on owns: refused (the identity provider is the source),
 *     for the current address and for the new one;
 *   - the undo link: single use, 7 days, kept only as its SHA-256, counted per network, never logged;
 *     it signs nobody in (it ends sessions and opens recovery);
 *   - a chain of changes (the attacker moves the address on again, so the next link goes to a mailbox
 *     they hold): undoing a change voids every later change of the account with it, so the owner's
 *     undo is final; undoing a later change first leaves the earlier links working;
 *   - a support (impersonation) session, an API key or a job's AuthData: refused.
 * Out of model: a hostile database administrator; a compromised mailbox of the new address together
 * with the person's own fresh session (that is the person).
 */

/**
 * Better Auth's own change-email route, switched off (`disabledPaths`, 404 for every method and
 * content type): an address changes only through identity's endpoints (email-change.ts), which ask for
 * the second step, mail the new address and hold the old one for its undo. The email-code plugin's
 * change routes are off with the rest of that plugin (sign-in-code-rule.ts `DISABLED_CODE_PATHS`).
 */
export const CHANGE_EMAIL_PATHS: readonly string[] = ["/change-email"];

/** Digits in the code mailed to the new address. */
export const EMAIL_CHANGE_CODE_LENGTH = 6;

/** How long the code of the person's own request works: fifteen minutes. */
export const EMAIL_CHANGE_CODE_MINUTES = 15;

/** How long an owner's or admin's proposal waits for the staff member: seven days. */
export const EMAIL_PROPOSAL_DAYS = 7;

/** Wrong codes a change survives: the fifth wrong one spends it (a new request is needed). */
export const EMAIL_CHANGE_TRIES = 5;

/** How long the previous address can undo the change ("This wasn't me"): seven days. */
export const EMAIL_UNDO_DAYS = 7;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The longest address the change takes (RFC 5321's path limit). */
export const EMAIL_MAX_LENGTH = 254;

const ADDRESS = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

/** A typed address, normalised, or null when it is not one the change takes. */
export function cleanNewEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = normalizeEmail(raw);
  if (email.length > EMAIL_MAX_LENGTH || !ADDRESS.test(email)) return null;
  return email;
}

/** The domain of a normalised address ("" when it has none). */
export function domainOf(email: string): string {
  const at = email.lastIndexOf("@");
  return at < 1 ? "" : email.slice(at + 1);
}

/** A new six-digit code. */
export function newChangeCode(): string {
  return String(randomInt(0, 10 ** EMAIL_CHANGE_CODE_LENGTH)).padStart(
    EMAIL_CHANGE_CODE_LENGTH,
    "0",
  );
}

/** The stored form of a code: an HMAC with the change's id in it (keyed by the Better Auth secret). */
export function changeCodeHash(key: string | Buffer, changeId: string, code: string): string {
  return createHmac("sha256", key).update(`email-change:${changeId}:${code}`).digest("hex");
}

/** Constant-time comparison of two hex hashes. */
export function sameHash(a: string, b: string): boolean {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** The undo link's token: 32 random bytes, base64url (43 characters). */
export function newUndoToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The shape of an undo token; anything else is refused before the database is asked. */
export const UNDO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The stored form of an undo token (its SHA-256). */
export function undoTokenHash(token: string): string {
  return createHash("sha256").update(`email-undo:${token}`).digest("hex");
}

export type ChangeKind = "self" | "proposal";

/** When the code of a change of this kind stops working. */
export function codeExpiry(kind: ChangeKind, now: number): Date {
  return new Date(
    now + (kind === "self" ? EMAIL_CHANGE_CODE_MINUTES * MINUTE : EMAIL_PROPOSAL_DAYS * DAY),
  );
}

/** When the undo window of a change confirmed at `now` closes. */
export function undoUntil(now: number): Date {
  return new Date(now + EMAIL_UNDO_DAYS * DAY);
}

/** A pending change as the confirm reads it. */
export interface PendingChange {
  id: string;
  taken: boolean;
  codeHash: string | null;
  attempts: number;
  codeExpiresAt: Date;
}

export type ConfirmVerdict =
  /** The code is right and the change may be made. */
  | { kind: "confirm" }
  /** A wrong code (or a change that can never be confirmed): one more try counted. */
  | { kind: "wrong"; attempts: number; spent: boolean }
  /** The change's time ran out. */
  | { kind: "expired" }
  /** No pending change. */
  | { kind: "none" };

/**
 * The decision about one typed code. A taken address is "wrong" for every code, so the person who
 * asked for someone else's address learns nothing by trying. The fifth wrong code spends the change.
 */
export function confirmVerdict(
  row: PendingChange | null,
  typed: string,
  hashOf: (changeId: string, code: string) => string,
  now: number,
): ConfirmVerdict {
  if (!row) return { kind: "none" };
  if (row.codeExpiresAt.getTime() <= now) return { kind: "expired" };
  const right =
    !row.taken &&
    row.codeHash !== null &&
    /^\d{6}$/.test(typed) &&
    sameHash(hashOf(row.id, typed), row.codeHash);
  if (right && row.attempts < EMAIL_CHANGE_TRIES) return { kind: "confirm" };
  const attempts = row.attempts + 1;
  return { kind: "wrong", attempts, spent: attempts >= EMAIL_CHANGE_TRIES };
}

/** A confirmed change as the undo reads it. */
export interface UndoableChange {
  status: string;
  undoUntil: Date | null;
}

/** Whether the undo link still works: confirmed, not undone, inside its window. One answer otherwise. */
export function undoVerdict(row: UndoableChange | null, now: number): "undo" | "gone" {
  if (!row || row.status !== "confirmed" || !row.undoUntil) return "gone";
  return row.undoUntil.getTime() > now ? "undo" : "gone";
}

/** Whether an address held by a confirmed change still is (its undo window is open). */
export function stillHeld(undoUntilAt: Date | null, now: number): boolean {
  return undoUntilAt !== null && undoUntilAt.getTime() > now;
}

// --- an owner's or admin's proposal -----------------------------------------------------------

/** The permission a proposal reads; role-only (owners and admins, @academorix/iam role-only.ts). */
export const EMAIL_PROPOSE_PERMISSION = "staff.email.propose";

export type ProposeRole = "owner" | "admin";

export type ProposeRefusal =
  /** Not an owner or admin of the whole academy, an API key, or AuthData built for a job. */
  | "not_allowed"
  /** Inside an Academorix support (impersonation) session. */
  | "support_session"
  /** The caller's own account: they change their own address themselves. */
  | "self"
  /** Not a staff member of the caller's active academy (or no such account). */
  | "not_found"
  /** An owner's address, proposed by an admin: only another owner may. */
  | "owner_needs_owner";

export type ProposeCallerVerdict =
  | { ok: true; role: ProposeRole }
  | { ok: false; refusal: ProposeRefusal };

/** Who may propose at all, from the caller's AuthData only (before anything is read about the target). */
export function proposeCallerVerdict(a: {
  method: string;
  readOnly: boolean;
  actingFor: boolean;
  /** `staff.email.propose` at the academy's root. */
  permitted: boolean;
  role: ProposeRole | null;
}): ProposeCallerVerdict {
  if (a.method === "api_key" || a.readOnly) return { ok: false, refusal: "not_allowed" };
  if (a.actingFor) return { ok: false, refusal: "support_session" };
  if (!a.permitted || !a.role || !ROLE_ONLY_HOLDERS.includes(a.role))
    return { ok: false, refusal: "not_allowed" };
  return { ok: true, role: a.role };
}

/** The decision about the target, in an order that tells each caller only what they may know. */
export function proposeTargetVerdict(t: {
  callerId: string;
  targetId: string;
  callerRole: ProposeRole;
  /** An active member of the caller's academy. */
  member: boolean;
  /** Staff there. */
  staff: boolean;
  /** An owner there. */
  owner: boolean;
}): { ok: true } | { ok: false; refusal: ProposeRefusal } {
  if (t.targetId === t.callerId) return { ok: false, refusal: "self" };
  if (!t.member || !t.staff) return { ok: false, refusal: "not_found" };
  if (t.owner && t.callerRole !== "owner") return { ok: false, refusal: "owner_needs_owner" };
  return { ok: true };
}
