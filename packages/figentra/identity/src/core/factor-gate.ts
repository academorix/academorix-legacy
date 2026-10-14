/*
 * The Factor Gate (spec 044 Requirement 7): after primary authentication, does this member need
 * a second factor, and may they still sign in without one? Pure — identity runs it at sign-in
 * with the member's academies' Security Policies (049 keys `security.factor.requireFor`,
 * `security.factor.graceDays`) and both apps route on its answer.
 */

/** Console roles an academy may hold to a second factor. */
export const PROTECTED_ROLES = [
  "owner",
  "admin",
  "medical",
  "finance",
  "dsl",
  "front_desk",
] as const;
export type ProtectedRole = (typeof PROTECTED_ROLES)[number];

export type AcceptedFactor = "totp" | "passkey";

export interface SecurityPolicy {
  requireFactorFor: readonly ProtectedRole[];
  /** 0–30 days, default 14. */
  graceDays: number;
  acceptedFactors: readonly AcceptedFactor[];
  /** When the requirement took effect (ISO); null = not active. */
  activatedAt: string | null;
}

export const DEFAULT_GRACE_DAYS = 14;

export type FactorGateResult =
  | { kind: "none" }
  | { kind: "challenge"; factors: ("totp" | "backup_code" | "passkey")[] }
  | { kind: "enrol_required"; accepted: AcceptedFactor[]; graceEndedAt: string }
  | { kind: "grace"; daysLeft: number; accepted: AcceptedFactor[]; graceEndsAt: string };

export interface GateMembership {
  roles: readonly string[];
  policy: SecurityPolicy | null;
  /** The member's first sign-in after the policy took effect (ISO), if any. */
  firstSignInAfterPolicy: string | null;
}

const DAY = 86_400_000;

/** The strictest requirement across every academy the member belongs to (7.5). */
export function factorRequirement(
  memberships: readonly GateMembership[],
  factors: { totp: boolean; passkeys: number },
  now: Date,
): FactorGateResult {
  const hasFactor = factors.totp || factors.passkeys > 0;
  const challenge = (): FactorGateResult => ({
    kind: "challenge",
    factors: [
      ...(factors.totp ? (["totp", "backup_code"] as const) : []),
      ...(factors.passkeys > 0 ? (["passkey"] as const) : []),
    ],
  });
  let strict: { end: number; accepted: AcceptedFactor[] } | null = null;
  for (const m of memberships) {
    const p = m.policy;
    if (!p?.activatedAt) continue;
    if (!m.roles.some((r) => (p.requireFactorFor as readonly string[]).includes(r))) continue;
    const activated = Date.parse(p.activatedAt);
    if (Number.isNaN(activated) || activated > now.getTime()) continue;
    const first = m.firstSignInAfterPolicy ? Date.parse(m.firstSignInAfterPolicy) : now.getTime();
    const start = Math.max(activated, Number.isNaN(first) ? now.getTime() : first);
    const grace = Math.min(30, Math.max(0, Math.trunc(p.graceDays)));
    const end = start + grace * DAY;
    const accepted = p.acceptedFactors.length ? [...p.acceptedFactors] : ["totp", "passkey"];
    if (!strict || end < strict.end) strict = { end, accepted: accepted as AcceptedFactor[] };
    else if (end === strict.end)
      // Same deadline: only factors both academies accept satisfy both.
      strict.accepted = strict.accepted.filter((f) => accepted.includes(f));
  }
  if (hasFactor) return challenge();
  if (!strict) return { kind: "none" };
  if (now.getTime() >= strict.end)
    return {
      kind: "enrol_required",
      accepted: strict.accepted,
      graceEndedAt: new Date(strict.end).toISOString(),
    };
  return {
    kind: "grace",
    daysLeft: Math.ceil((strict.end - now.getTime()) / DAY),
    accepted: strict.accepted,
    graceEndsAt: new Date(strict.end).toISOString(),
  };
}
