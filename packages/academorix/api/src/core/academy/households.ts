import type {
  AthleteStatus,
  CommunicationPrefs,
  ConsentKind,
  Id,
  Money,
  Relationship,
} from "@academorix/domain";

import type { Page } from "../client";

/*
 * Households — the console's Families page in one read. Two children share a household when
 * they share a guardian (connected components over guardian ↔ athlete links); an athlete with
 * no guardian (an adult) is a household of one. The id is the lowest guardian user id in the
 * component (the athlete id for a household of one) — stable across reloads and shareable.
 *
 * Visibility follows the athlete list: staff see households with at least one child under
 * their scope, a coach sees households with a child on a team they coach — and then only the
 * children they may see.
 */

export interface AdminHouseholdGuardian {
  userId: Id<"user">;
  name: string;
  email: string;
  phone: string | null;
  /** Relationship to each child of the household. */
  relationships: readonly { athleteId: Id<"athlete">; relationship: Relationship }[];
  isPrimary: boolean;
  isPayer: boolean;
  /** The guardian's contact preference (their first link's, in guardian order). */
  communication: CommunicationPrefs;
}

export interface AdminHouseholdChild {
  athleteId: Id<"athlete">;
  name: string;
  firstName: string;
  age: number;
  /** Active team names, comma separated ("U12 Falcons, Swim Squad"). */
  teams: string;
  status: AthleteStatus;
  /** What is still owed on the child's payable invoices; null when nothing. */
  balance: Money | null;
  /**
   * Given by the guardian themself and in force (ACA-2584): a paper form on file or a migrated
   * staff-recorded yes is never `true` here (see `consentStanding`).
   */
  consents: Readonly<Record<ConsentKind, boolean>>;
  /**
   * Who stands behind each consent in force (ACA-2584, as the safety coverage report counts it):
   * `given` by the guardian, `paper` (a signed paper form on file), `paper_legacy` (recorded by
   * staff before paper forms were kept, no form attached), `unconfirmed` (R4: a migrated tick
   * nobody's name was recorded with, "Recorded by the academy, not confirmed", never counted), or
   * `not_given`.
   */
  consentStanding: Readonly<Record<ConsentKind, HouseholdConsentStanding>>;
}

export type HouseholdConsentStanding =
  | "given"
  | "paper"
  | "paper_legacy"
  | "unconfirmed"
  | "not_given";

export type HouseholdConsentStatus = "complete" | "partial" | "none";

export interface AdminHouseholdRow {
  id: string;
  /** "Al Mansoori household" — the primary guardian's surname. */
  name: string;
  /** Primary first, then by name. */
  guardians: readonly AdminHouseholdGuardian[];
  /** Oldest first. */
  children: readonly AdminHouseholdChild[];
  payerUserIds: readonly Id<"user">[];
  /** Sum of the children's balances (one currency per academy); null when nothing is owed. */
  balance: Money | null;
  /** Branches the children train at (names, and their scope ids for filters). */
  branches: readonly string[];
  branchScopeIds: readonly Id<"scope">[];
  /** The primary guardian's contact preference. */
  contactPreference: CommunicationPrefs | null;
  /**
   * Consents across the children (photo / medical / transport each). ACA-2584: `granted` counts
   * only the guardian's own yes; `paper` and `paperLegacy` are counted apart and never added to
   * it, so `complete` means every consent was given by a guardian (paper still waits for them).
   */
  consents: {
    status: HouseholdConsentStatus;
    granted: number;
    paper: number;
    paperLegacy: number;
    total: number;
  };
}

export interface AdminHouseholdQuery {
  /** Guardian name / email / phone or child name. */
  q?: string;
  branchScopeId?: Id<"scope">;
  /** Only households that owe something. */
  owing?: boolean;
  /** Only households whose consents are not all given by a guardian (paper on file still counts as missing). */
  missingConsents?: boolean;
  /** Opaque cursor from the previous page. */
  cursor?: string;
  /** 1–100, default 50. */
  limit?: number;
}

export interface HouseholdsApi {
  /** Families (console). Reads: athlete-list visibility (staff scope, a coach's teams). */
  adminHouseholds(query?: AdminHouseholdQuery): Promise<Page<AdminHouseholdRow>>;
}
