import type {
  FactSource,
  PartyRole,
  VerificationRetentionClass,
  VerificationPurpose,
} from "./contract";
import { PURPOSE_SUBJECT } from "./contract";

/** Checks a person check may run. Biometric checks only where the policy justifies them. */
export const PERSON_CHECKS = ["document", "liveness", "face_match"] as const;
export type PersonCheck = (typeof PERSON_CHECKS)[number];

/** KYB rules (plan §4.1): evidence hierarchy, which parties need their own KYC, representative authority. */
export interface BusinessPolicyRules {
  /** Sources that may auto-approve a registry fact; `declared` is never enough on its own. */
  acceptedSources: readonly Exclude<FactSource, "declared">[];
  /** Party roles that must each pass a linked `business_party` case. */
  partiesRequiringKyc: readonly PartyRole[];
  /** A shareholder at or above this percentage counts as a UBO; null = the vendor's UBO list as is. */
  uboThresholdPct: number | null;
  /** The onboarding person must prove authority to bind the entity (separate from the registry match). */
  requireRepresentativeAuthority: boolean;
}

/**
 * A policy decides who must be verified, how, and for how long. Versioned: a case records the version
 * it ran under, and a change is a new version, never an edit. A tenant may only switch on purposes the
 * platform allows; it can never lower a platform control.
 */
export interface VerificationPolicy {
  purpose: VerificationPurpose;
  version: number;
  /** ISO 3166-1 alpha-2; empty means nothing is required yet (off everywhere). */
  countries: readonly string[];
  /** Persons: checks the provider must run. Empty for business purposes. */
  checks: readonly PersonCheck[];
  /** Screening stays off unless the owner turns it on; never on for a business without a decision. */
  amlScreening: boolean;
  /** Days a `verified` result stays valid; null = does not expire (a document expiry still applies). */
  validDays: number | null;
  /** Days per data class; null = not decided by counsel yet, which blocks the policy from applying. */
  retentionDays: Readonly<Record<VerificationRetentionClass, number | null>>;
  /** Attempts (provider sessions) per case before `attempts_exhausted` sends it to review. */
  maxAttempts: number;
  /** The notice text version shown before a check; recorded on the consent. */
  noticeVersion: string;
  /** Minors never submit documents or biometrics themselves; a guardian consents. */
  allowMinorSubject: false;
  /** Required for business purposes, absent for persons. */
  business?: BusinessPolicyRules;
}

/**
 * Problems that stop a policy from being saved as a new version. An empty country list is valid (the
 * policy is off); a non-empty one needs every decision a human owes it (17.1, counsel on retention).
 */
export function validateVerificationPolicy(policy: VerificationPolicy): string[] {
  const problems: string[] = [];
  const kind = PURPOSE_SUBJECT[policy.purpose];
  if (!Number.isInteger(policy.version) || policy.version < 1)
    problems.push("version must be an integer from 1");
  for (const c of policy.countries)
    if (!/^[A-Z]{2}$/.test(c)) problems.push(`country "${c}" is not an ISO 3166-1 alpha-2 code`);
  if (!Number.isInteger(policy.maxAttempts) || policy.maxAttempts < 1)
    problems.push("maxAttempts must be at least 1");
  if (policy.validDays !== null && (!Number.isInteger(policy.validDays) || policy.validDays < 1))
    problems.push("validDays must be a positive whole number or null");
  if (kind === "person") {
    if (policy.business) problems.push("a person policy has no business rules");
    if (policy.countries.length > 0 && policy.checks.length === 0)
      problems.push("a person policy needs at least one check");
    if (policy.checks.includes("face_match") && !policy.checks.includes("document"))
      problems.push("face_match needs the document check");
  } else {
    if (policy.checks.length > 0)
      problems.push("a business policy runs no person checks; parties get their own cases");
    if (!policy.business) problems.push("a business policy needs business rules");
    else {
      if (policy.business.acceptedSources.length === 0)
        problems.push("a business policy needs an accepted source");
      const t = policy.business.uboThresholdPct;
      if (t !== null && (t <= 0 || t > 100)) problems.push("uboThresholdPct must be in (0, 100]");
    }
  }
  if (policy.countries.length > 0) {
    if (!policy.noticeVersion.trim()) problems.push("an active policy needs a notice version");
    for (const [cls, days] of Object.entries(policy.retentionDays))
      if (days === null) problems.push(`retention for ${cls} is not decided`);
      else if (!Number.isInteger(days) || days < 1)
        problems.push(`retention for ${cls} must be a positive whole number`);
  }
  return problems;
}

/** A change is a new version, never an edit of a version a case may have run under. */
export function isValidNextPolicyVersion(
  previous: VerificationPolicy | null,
  next: VerificationPolicy,
): boolean {
  if (previous === null) return next.version === 1;
  return previous.purpose === next.purpose && next.version === previous.version + 1;
}

export function verificationPolicyApplies(policy: VerificationPolicy, country: string): boolean {
  return policy.countries.includes(country.toUpperCase());
}

/** What the policy asks of one subject. A minor is routed to the guardian, never checked. */
export type VerificationRequirement = "not_required" | "required" | "guardian_route";

export function verificationRequirementFor(
  policy: VerificationPolicy,
  subject: { country: string; isMinor: boolean },
): VerificationRequirement {
  if (!verificationPolicyApplies(policy, subject.country)) return "not_required";
  if (subject.isMinor) return "guardian_route";
  return "required";
}

export function verificationAttemptsLeft(policy: VerificationPolicy, attemptsUsed: number): number {
  return Math.max(0, policy.maxAttempts - attemptsUsed);
}

export function isStillValid(verifiedAt: string, validDays: number | null, now: Date): boolean {
  if (validDays === null) return true;
  return now.getTime() < new Date(verifiedAt).getTime() + validDays * 86_400_000;
}

/**
 * When a `verified` result lapses (plan §4.4): the earlier of the policy validity and the document's
 * own expiry. Null when neither applies.
 */
export function verificationExpiresAt(
  verifiedAt: string,
  validDays: number | null,
  documentExpiry: string | null,
): string | null {
  const candidates: number[] = [];
  if (validDays !== null) candidates.push(new Date(verifiedAt).getTime() + validDays * 86_400_000);
  if (documentExpiry) candidates.push(new Date(documentExpiry).getTime());
  if (candidates.length === 0) return null;
  return new Date(Math.min(...candidates)).toISOString();
}
