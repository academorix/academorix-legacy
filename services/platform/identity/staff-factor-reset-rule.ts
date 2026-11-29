import { isRoleOnlyPermission, ROLE_ONLY_HOLDERS, STAFF_ROLE_KEYS } from "@academorix/iam";

/*
 * The pure rules of "Reset second step" on Staff detail (ACA-2767; the endpoint is
 * staff-factor-reset.ts). No I/O, so every rule is unit-tested without Encore.
 *
 * Threat model (stated before the code, HIGH):
 *   - a staff member without the owner / admin role, a branch-scoped admin, or a custom role tries
 *     to clear someone's factors (account takeover by an insider);
 *   - a stolen owner / admin session with no fresh second step, or one confirmed only with a code
 *     mailed to the session's own address (session + mailbox), resets a colleague;
 *   - an Academorix operator inside a support session acts on the academy's staff as the owner;
 *   - an academy API key or an AI workflow's read-only AuthData calls it;
 *   - an admin removes an owner's factors (privilege inversion), or anyone removes the factors of
 *     the academy's only owner (which would let the owner's mailbox own the academy);
 *   - an admin of academy A reaches a person who is only in academy B (tenant isolation), or learns
 *     anything about that person's other academies, factors or operator status from the answer;
 *   - the reset spills beyond the academy: the account is used by other academies, is on the Ops
 *     roster or is an Oversight official, where one academy must never decide (Ops support, with a
 *     second approver, ACA-2707);
 *   - a replayed or doubled request resets twice or answers differently;
 *   - a reset that leaves a session alive (a session that passed the old factor must not outlive it).
 * Out of model: a hostile database administrator, a compromised device of the owner, two colluding
 * owners (two owners are the academy), and an access JWT already minted before the reset (it lives to
 * its own short expiry; ACA-2783 adds refresh-token revocation).
 *
 * Every refusal is one value-free answer: which rule failed is said only where the caller may know
 * it (self, an owner's reset by an admin, the sole owner), and "account-wide" folds other academies,
 * the Ops roster and Oversight into one word so nobody learns which.
 */

/** How long enrolment stays open after a reset (the member's next sign-in sets up a new factor). */
export const STAFF_RESET_ENROL_DAYS = 7;
export const STAFF_RESET_ENROL_MS = STAFF_RESET_ENROL_DAYS * 24 * 3_600_000;

/** The reason the owner or admin types: shown in the audit log, so plain words of a sane length. */
export const STAFF_RESET_REASON_MIN = 5;
export const STAFF_RESET_REASON_MAX = 500;

/** The permission the reset reads; role-only (owners and admins, @academorix/iam role-only.ts). */
export const STAFF_RESET_PERMISSION = "staff.security.reset";

export type StaffResetRole = "owner" | "admin";

export type StaffResetRefusal =
  /** Not an owner or admin of the whole academy, an API key, or AuthData built for a job. */
  | "not_allowed"
  /** Inside an Academorix support (impersonation) session. */
  | "support_session"
  /** The caller's own account. */
  | "self"
  /** Not a staff member of the caller's active academy (or no such account): `not_found`. */
  | "not_found"
  /** An owner's factors, asked by an admin: only another owner may. */
  | "owner_needs_owner"
  /** The academy's only owner: Ops support recovery. */
  | "sole_owner"
  /** Used beyond this academy (another academy, the Ops roster, Oversight): Ops support. */
  | "account_wide"
  /** The account has no second step to remove. */
  | "nothing_to_reset";

export type StaffResetVerdict = { ok: true } | { ok: false; refusal: StaffResetRefusal };

/** The caller's verdict: when it passes, the role over the whole academy it passed with. */
export type StaffResetCallerVerdict =
  | { ok: true; role: StaffResetRole }
  | { ok: false; refusal: StaffResetRefusal };

/** A grant as AuthData and iam's resolve carry it. */
export interface GrantFacts {
  role: string | null;
  permission: string | null;
  scopePath: string;
  startsAt: string | null;
  expiresAt: string | null;
}

/** Whether a grant is in force at `now` (started, not ended). */
export function grantActive(g: Pick<GrantFacts, "startsAt" | "expiresAt">, now: number): boolean {
  const starts = g.startsAt ? Date.parse(g.startsAt) : Number.NEGATIVE_INFINITY;
  const ends = g.expiresAt ? Date.parse(g.expiresAt) : Number.POSITIVE_INFINITY;
  return !(starts > now) && ends > now;
}

/**
 * The caller's role over the WHOLE academy: an active owner or admin grant at its root (the first
 * label of a granted path). A branch-scoped owner or admin is not one: the reset is account-wide.
 * Owner wins when both are held.
 */
export function academyRoleOf(
  grants: readonly GrantFacts[],
  rootPath: string | null,
  now: number,
): StaffResetRole | null {
  if (!rootPath) return null;
  const at = (role: StaffResetRole) =>
    grants.some((g) => g.role === role && g.scopePath === rootPath && grantActive(g, now));
  if (at("owner")) return "owner";
  if (at("admin")) return "admin";
  return null;
}

/** The academy's root path from the caller's granted paths (every path starts with it). */
export function rootPathOf(grantedPaths: readonly string[]): string | null {
  const first = grantedPaths[0];
  if (!first) return null;
  return first.split(".")[0] || null;
}

const STAFF_ROLES = new Set<string>(STAFF_ROLE_KEYS);

/**
 * Whether the target is staff of the academy: an active grant of a staff role (owner, admin, branch
 * manager, front desk, finance, medical, coach, head coach, DSL, viewer) or a custom role / single
 * permission (resolve expands a custom role into permission grants). A guardian or an athlete alone
 * is not: the reset lives on Staff detail.
 */
export function isStaffMember(grants: readonly GrantFacts[], now: number): boolean {
  return grants.some(
    (g) =>
      grantActive(g, now) &&
      (g.role ? STAFF_ROLES.has(g.role) : !!g.permission && !isRoleOnlyPermission(g.permission)),
  );
}

/** Whether the target holds an owner grant anywhere in the academy (an owner's reset needs an owner). */
export function holdsOwner(grants: readonly GrantFacts[], now: number): boolean {
  return grants.some((g) => g.role === "owner" && grantActive(g, now));
}

/**
 * Who may ask at all, from the caller's AuthData only (before the fresh factor and before anything is
 * read about the target, so a refused caller learns nothing about anyone).
 */
export function callerVerdict(a: {
  method: string;
  /** AuthData issued to a system job (`identity.memberAuthData`) or a purpose. */
  readOnly: boolean;
  actingFor: boolean;
  /** `staff.security.reset` at the academy's root. */
  permitted: boolean;
  role: StaffResetRole | null;
}): StaffResetCallerVerdict {
  if (a.method === "api_key" || a.readOnly) return { ok: false, refusal: "not_allowed" };
  if (a.actingFor) return { ok: false, refusal: "support_session" };
  if (!a.permitted || !a.role || !ROLE_ONLY_HOLDERS.includes(a.role))
    return { ok: false, refusal: "not_allowed" };
  return { ok: true, role: a.role };
}

/** What the server read about the target, inside the caller's academy and beyond it. */
export interface TargetFacts {
  callerId: string;
  targetId: string;
  callerRole: StaffResetRole;
  /** An active membership of the caller's academy. */
  member: boolean;
  /** Staff there (`isStaffMember`). */
  staff: boolean;
  /** An owner there (`holdsOwner`). */
  owner: boolean;
  /** Active owners at the academy's root. */
  rootOwners: number;
  /** Memberships of OTHER academies that are not `left` (active, pending or suspended). */
  otherAcademies: number;
  /** On the Ops roster; "unknown" when the roster can't be read (treated as on it). */
  operator: boolean | "unknown";
  /** An Oversight official (`authority_members`). */
  authority: boolean;
  /** A passkey, an authenticator app or unused backup codes. */
  hasFactor: boolean;
}

/** The decision about the target, in an order that tells each caller only what they may know. */
export function targetVerdict(t: TargetFacts): StaffResetVerdict {
  if (t.targetId === t.callerId) return { ok: false, refusal: "self" };
  if (!t.member || !t.staff) return { ok: false, refusal: "not_found" };
  if (t.owner && t.callerRole !== "owner") return { ok: false, refusal: "owner_needs_owner" };
  if (t.owner && t.rootOwners <= 1) return { ok: false, refusal: "sole_owner" };
  if (t.otherAcademies > 0 || t.operator !== false || t.authority)
    return { ok: false, refusal: "account_wide" };
  if (!t.hasFactor) return { ok: false, refusal: "nothing_to_reset" };
  return { ok: true };
}

/**
 * Control characters and the invisible / bidirectional marks that can disguise text in the audit log
 * (C0 and C1 controls, zero-width marks, bidi embeddings, overrides and isolates, the BOM). Line
 * breaks and tabs are ordinary in a typed reason and are let through.
 */
function hiddenCharacter(code: number): boolean {
  if (code === 0x09 || code === 0x0a || code === 0x0d) return false;
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff
  );
}

/**
 * The reason, trimmed, or null when it is too short, too long (counted in UTF-16 units, as the
 * console's field counts) or carries hidden characters.
 */
export function reasonOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const reason = raw.trim();
  if (reason.length < STAFF_RESET_REASON_MIN || reason.length > STAFF_RESET_REASON_MAX) return null;
  for (const ch of reason) if (hiddenCharacter(ch.codePointAt(0) ?? 0)) return null;
  return reason;
}

/** When enrolment closes for a reset made at `now`. */
export function enrolUntilAfter(now: number): Date {
  return new Date(now + STAFF_RESET_ENROL_MS);
}

/**
 * The reset's window as the member's status reads it: open while the account has no factor and the
 * window has not closed. Null otherwise (enrolled, never reset, or the window has passed).
 */
export function resetWindowOpen(input: {
  enrolUntil: Date | null;
  enrolled: boolean;
  now: Date;
}): Date | null {
  if (input.enrolled || !input.enrolUntil) return null;
  return input.enrolUntil.getTime() > input.now.getTime() ? input.enrolUntil : null;
}

/**
 * The factor kinds the member is emailed about, one mail each, from what the reset removed. Backup
 * codes go with the factor they came with, so they are named only when nothing else was removed.
 */
export function removedKinds(r: {
  totpRemoved: boolean;
  passkeysRemoved: number;
  backupCodesRemoved: number;
}): ("totp" | "passkey" | "backup_codes")[] {
  const kinds: ("totp" | "passkey" | "backup_codes")[] = [];
  if (r.passkeysRemoved > 0) kinds.push("passkey");
  if (r.totpRemoved) kinds.push("totp");
  if (kinds.length === 0 && r.backupCodesRemoved > 0) kinds.push("backup_codes");
  return kinds;
}
