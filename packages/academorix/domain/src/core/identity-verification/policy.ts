import type { VerificationPurpose } from "./contract";

/**
 * A policy decides who must be verified, how, and for how long. Versioned: a case records the version
 * it ran under, and a change is a new version, never an edit.
 */
export interface VerificationPolicy {
  purpose: VerificationPurpose;
  version: number;
  /** ISO 3166-1 alpha-2; empty means nothing is required yet (off everywhere). */
  countries: readonly string[];
  /** Persons: checks the provider must run. Ignored for business purposes. */
  checks: readonly ("document" | "liveness" | "face_match")[];
  /** Screening stays off unless the owner turns it on. */
  amlScreening: boolean;
  /** Days a `verified` result stays valid; null = does not expire. */
  validDays: number | null;
  /** Days provider evidence is kept (the shortest the purpose allows). */
  evidenceRetentionDays: number;
  maxAttempts: number;
  /** Minors never submit documents or biometrics themselves; a guardian consents. */
  allowMinorSubject: false;
}

export function policyApplies(policy: VerificationPolicy, country: string): boolean {
  return policy.countries.includes(country.toUpperCase());
}

export function isStillValid(verifiedAt: string, validDays: number | null, now: Date): boolean {
  if (validDays === null) return true;
  return now.getTime() < new Date(verifiedAt).getTime() + validDays * 86_400_000;
}
