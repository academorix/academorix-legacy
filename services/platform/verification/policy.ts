import { createHash } from "node:crypto";

import type { Purpose, SubjectKind } from "./domain";

/*
 * The versioned policy engine (backlog 17.4; plan §4.1). A policy decides who may (or must) be
 * verified for a purpose, which checks the provider workflow runs, how long a result stays valid,
 * how long the provider may keep the evidence and how many attempts a case gets.
 *
 * Versions are APPEND-ONLY: a change is a new entry with `version + 1`, never an edit. Every case
 * stores the version and its hash (`policyHash`), and `policy.test.ts` pins the hash of every
 * published version so an edit fails CI. An old case keeps being explained by its own version.
 *
 * Open decisions (owner, 17.1; counsel, 18.8) are carried as explicit values, not guesses:
 *   - `countries: null`       no launch-country restriction yet (17.1 decides the list);
 *   - `validDays: null`       a result does not lapse by time — only by the document's own expiry;
 *   - `recordRetentionDays: null` case metadata is kept until counsel sets a period;
 *   - `evidenceRetentionDays` the provider-held evidence (images, selfies) is deleted at the
 *     provider this many days after the decision — the shortest period that still lets a reviewer
 *     look at a disputed result (plan §8: "shortest supported period"). Raise only with counsel.
 */

export type Check = "document" | "liveness" | "face_match" | "registry" | "key_people";

export interface VerificationPolicy {
  purpose: Purpose;
  version: number;
  subject: SubjectKind;
  /** Role keys that make the subject eligible (the caller must hold one in the academy). */
  eligibleRoles: readonly string[];
  /** ISO 3166-1 alpha-2 document / registry countries accepted; null = not restricted yet. */
  countries: readonly string[] | null;
  /** What the provider workflow is configured to run (documented here, enforced in its console). */
  checks: readonly Check[];
  /** AML / sanctions screening stays off unless an approved written policy turns it on. */
  amlScreening: false;
  /** Days a verified result stays valid; null = until the document expires. */
  validDays: number | null;
  /** Days after the decision the provider-held evidence is deleted at the provider. */
  evidenceRetentionDays: number;
  /** Days after a case closes its metadata is purged; null = not set (counsel). */
  recordRetentionDays: number | null;
  /** Provider sessions per case before a reviewer must reopen it. */
  maxAttempts: number;
  /** A child never submits a document or selfie; guardian-led flows only. */
  allowMinorSubject: false;
}

/** Staff roles that work with children (the read-only `viewer` is not asked). Literal: a version is frozen. */
const STAFF = [
  "owner",
  "admin",
  "branch_manager",
  "front_desk",
  "finance",
  "medical",
  "coach",
  "head_coach",
  "dsl",
] as const;

/** Append-only. Never edit a published entry: add the next version. */
export const POLICIES: readonly VerificationPolicy[] = Object.freeze([
  {
    purpose: "staff_onboarding",
    version: 1,
    subject: "individual",
    eligibleRoles: STAFF,
    countries: null,
    checks: ["document", "liveness", "face_match"],
    amlScreening: false,
    validDays: null,
    evidenceRetentionDays: 30,
    recordRetentionDays: null,
    maxAttempts: 3,
    allowMinorSubject: false,
  },
  {
    purpose: "guardian_step_up",
    version: 1,
    subject: "individual",
    eligibleRoles: ["guardian"],
    countries: null,
    checks: ["document", "liveness", "face_match"],
    amlScreening: false,
    validDays: null,
    evidenceRetentionDays: 30,
    recordRetentionDays: null,
    maxAttempts: 3,
    allowMinorSubject: false,
  },
  {
    purpose: "tenant_admin",
    version: 1,
    subject: "individual",
    eligibleRoles: ["owner", "admin"],
    countries: null,
    checks: ["document", "liveness", "face_match"],
    amlScreening: false,
    validDays: null,
    evidenceRetentionDays: 30,
    recordRetentionDays: null,
    maxAttempts: 3,
    allowMinorSubject: false,
  },
  {
    purpose: "business_payouts",
    version: 1,
    subject: "organization",
    eligibleRoles: ["owner"],
    countries: null,
    checks: ["registry", "key_people"],
    amlScreening: false,
    validDays: null,
    evidenceRetentionDays: 30,
    recordRetentionDays: null,
    maxAttempts: 3,
    allowMinorSubject: false,
  },
] satisfies VerificationPolicy[]);

/** The newest version for a purpose (what a new case runs under). */
export function latestPolicy(purpose: Purpose): VerificationPolicy {
  const all = POLICIES.filter((p) => p.purpose === purpose);
  const p = all.reduce<VerificationPolicy | undefined>(
    (best, x) => (!best || x.version > best.version ? x : best),
    undefined,
  );
  if (!p) throw new Error(`no verification policy for ${purpose}`);
  return p;
}

/** The exact version a case ran under; falls back to the latest for a pre-versioning case. */
export function policyAt(purpose: Purpose, version: string | number): VerificationPolicy {
  const n = typeof version === "number" ? version : Number.parseInt(version, 10);
  return POLICIES.find((p) => p.purpose === purpose && p.version === n) ?? latestPolicy(purpose);
}

/** Stable sha-256 of a policy version (sorted keys). Pinned in policy.test.ts. */
export function policyHash(p: VerificationPolicy): string {
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v as object)
              .sort()
              .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
          )
        : v;
  return createHash("sha256")
    .update(JSON.stringify(canon(p)))
    .digest("hex");
}

export interface PolicyInput {
  purpose: Purpose;
  /** Role keys the subject holds in the academy (from AuthData). */
  roles: readonly string[];
  /** ISO 3166-1 alpha-2 claimed document / registry country, when given. */
  country: string | null;
}

export type PolicyDecision =
  | { allowed: true; policy: VerificationPolicy }
  | {
      allowed: false;
      policy: VerificationPolicy;
      code: "not_eligible" | "country" | "minor_subject";
    };

/**
 * Whether the caller may open a case for `purpose` under the current policy. A signed-in subject
 * whose only academy role is `athlete` is refused (`minor_subject`): an athlete may be a child, and
 * a child never submits a document or selfie (guardian-led flows, 17.6).
 */
export function evaluatePolicy(i: PolicyInput): PolicyDecision {
  const policy = latestPolicy(i.purpose);
  const roles = new Set(i.roles);
  if (
    policy.subject === "individual" &&
    roles.has("athlete") &&
    ![...roles].some((r) => r !== "athlete")
  )
    return { allowed: false, policy, code: "minor_subject" };
  if (!policy.eligibleRoles.some((r) => roles.has(r)))
    return { allowed: false, policy, code: "not_eligible" };
  if (policy.countries && i.country && !policy.countries.includes(i.country))
    return { allowed: false, policy, code: "country" };
  return { allowed: true, policy };
}
