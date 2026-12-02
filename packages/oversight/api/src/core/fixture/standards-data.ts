import type { StandardKey, StandardSource } from "../../contracts/academies";
import type { SportKey, TextRef } from "../../contracts/common";
import type { StandardRenewal, StandardVerifier } from "../../contracts/standards";
import type { AcademyKey, OfficeSlot, OfficialKey } from "./base";

/*
 * What the STANDARDS domain adds to the sample world, for no jurisdiction in particular: how
 * each of the pack's 28 standards is renewed and verified, the draft of version 4 with its one
 * change, the other authority's pack the officials can read, and the rulebook. Names, the
 * owner of the other pack and every legal reference are the authority's (./authorities.ts).
 * Every figure counts academies, adults or sessions: never children.
 */

type PerOffice = Record<OfficeSlot, number>;

export const sumOffices = (v: PerOffice, offices: readonly OfficeSlot[]) =>
  offices.reduce((n, o) => n + v[o], 0);

export const STANDARD_META: Record<
  string,
  { renewal: StandardRenewal; verifiers: readonly StandardVerifier[] }
> = {
  "licensing.trade_licence": { renewal: "on_expiry", verifiers: ["registry"] },
  "licensing.sports_permit": { renewal: "every_12_months", verifiers: ["licensing"] },
  "licensing.insurance": { renewal: "on_expiry", verifiers: ["reviewer"] },
  "licensing.reports_on_time": { renewal: "each_quarter", verifiers: ["system"] },
  "licensing.policies_published": { renewal: "every_12_months", verifiers: ["reviewer"] },
  "people.background_check": {
    renewal: "continuous",
    verifiers: ["system", "inspection_sample"],
  },
  "people.coaching_licence": { renewal: "continuous", verifiers: ["system"] },
  "people.first_aid": { renewal: "continuous", verifiers: ["system"] },
  "people.coach_register": { renewal: "continuous", verifiers: ["coach_register"] },
  "people.head_coach_level": { renewal: "each_visit", verifiers: ["inspector"] },
  "safeguarding.lead_named": { renewal: "every_12_months", verifiers: ["reviewer"] },
  "safeguarding.training_coverage": { renewal: "every_24_months", verifiers: ["system"] },
  "safeguarding.triage_on_time": { renewal: "continuous", verifiers: ["system"] },
  "safeguarding.referrals_on_time": { renewal: "continuous", verifiers: ["system"] },
  "safeguarding.no_triage_overdue": { renewal: "continuous", verifiers: ["system"] },
  "health_safety.emergency_plan": { renewal: "every_12_months", verifiers: ["reviewer"] },
  "health_safety.sessions_within_ratio": { renewal: "continuous", verifiers: ["system"] },
  "health_safety.first_aider_on_session": { renewal: "continuous", verifiers: ["system"] },
  "health_safety.incidents_signed_off": { renewal: "continuous", verifiers: ["system"] },
  "health_safety.equipment_checks": { renewal: "daily_log", verifiers: ["inspector"] },
  "facilities.last_inspection_result": { renewal: "each_visit", verifiers: ["inspector"] },
  "facilities.findings_closed_in_time": { renewal: "each_visit", verifiers: ["inspector"] },
  "facilities.premises_approved": { renewal: "on_change", verifiers: ["reviewer", "inspector"] },
  "financial.fees_policy_published": { renewal: "every_12_months", verifiers: ["reviewer"] },
  "financial.money_complaints_resolved": { renewal: "continuous", verifiers: ["system"] },
  "financial.no_overdue_fine": { renewal: "continuous", verifiers: ["system"] },
  "family.family_survey": { renewal: "every_12_months", verifiers: ["survey"] },
  "family.complaints_per_100": { renewal: "continuous", verifiers: ["system"] },
};

/** The standard the boards draw in full (board CcStandard). */
export const BOARD_STANDARD: StandardKey = "people.background_check";

/** Versions of the pack before the one in force: when each began. */
export const PACK_HISTORY = [
  { version: "3", from: "2026-09-01" },
  { version: "2", from: "2025-09-01", to: "2026-08-31" },
] as const;

/** The draft of the next version (boards CcStandards, CcPackPublish). */
export const DRAFT = {
  id: "pack_draft",
  version: "4",
  takesEffect: "2027-02-01",
  graceDays: 60,
  savedAt: "2026-11-14T16:22:00",
  savedBy: "licensing" as OfficialKey,
  minNoticeDays: 30,
  graceChoices: [0, 30, 60, 90],
  /** Score changes in the days after a version takes effect are labelled as caused by it. */
  labelDays: 30,
} as const;

export const PACK_IN_FORCE_ID = "pack_in_force";
export const PACK_FOREIGN_ID = "pack_other";

/** The one change the draft holds: safeguarding training renewed every year. */
export const DRAFT_CHANGE = {
  standard: "safeguarding.training_coverage" as StandardKey,
  before: "every_24_months" as StandardRenewal,
  after: "every_12_months" as StandardRenewal,
  why: { key: "training_every_year", params: { date: "2026-11-03" } } satisfies TextRef,
  /** Academies that will need to renew sooner, and their adults due in the year it starts. */
  academies: { a: 11, b: 15, c: 12 } satisfies PerOffice,
  staffDue: { a: 61, b: 84, c: 67 } satisfies PerOffice,
  year: 2027,
} as const;

/** Removing the grace of the board's standard: who would fall to the lowest band today. */
export const GRACE_EFFECT = {
  academies: { a: 5, b: 7, c: 4 } satisfies PerOffice,
  staffInGrace: { a: 6, b: 9, c: 6 } satisfies PerOffice,
  named: ["falcons", "football_portal"] as readonly AcademyKey[],
};

/** How academies meet the board's standard today, office by office (board CcStandard). */
export const BOARD_MEETING = {
  notMet: { a: 2, b: 0, c: 1 } satisfies PerOffice,
  beforeFirstReport: { a: 2, b: 2, c: 2 } satisfies PerOffice,
  failed: { academy: "karate" as AcademyKey, since: "2026-10-21", foundBy: "inspector_b" as const },
};

/** Academies that do not meet a standard, per office: the fixture's own for every other one. */
export function notMetOf(key: string, gate: boolean): PerOffice {
  if (key === BOARD_STANDARD) return BOARD_MEETING.notMet;
  const seed = [...key].reduce((n, c) => n + c.charCodeAt(0), 0);
  const of = (i: number) => (gate ? (seed + i) % 2 : 2 + ((seed + i * 7) % 6));
  return { a: of(0), b: of(1), c: of(2) };
}

// ---------------------------------------------------------------------------------------------
// The other authority's pack
// ---------------------------------------------------------------------------------------------

export const FOREIGN_PACK = {
  version: "1",
  inForceFrom: "2026-03-01",
  sport: "swimming" as SportKey,
  academies: { a: 11, b: 16, c: 11 } satisfies PerOffice,
  standards: [
    {
      key: "swim.coach_licence",
      source: "registry",
      renewal: "continuous",
      gate: true,
      verifiers: ["owner_register"],
    },
    {
      key: "swim.lifeguard",
      source: "inspection",
      renewal: "every_session",
      gate: true,
      verifiers: ["inspector"],
    },
    {
      key: "swim.water_tests",
      source: "document",
      renewal: "daily_log",
      gate: false,
      verifiers: ["inspector"],
    },
    {
      key: "swim.learn_ratio",
      source: "system",
      renewal: "continuous",
      gate: false,
      verifiers: ["system"],
    },
    {
      key: "swim.rescue_kit",
      source: "inspection",
      renewal: "every_12_months",
      gate: false,
      verifiers: ["inspector"],
    },
    {
      key: "swim.coach_training",
      source: "declaration",
      renewal: "every_12_months",
      gate: false,
      verifiers: ["owner_body"],
    },
    {
      key: "swim.safeguarding_module",
      source: "registry",
      renewal: "every_24_months",
      gate: false,
      verifiers: ["owner_register"],
    },
    {
      key: "swim.competitors",
      source: "owner_record",
      renewal: "each_season",
      gate: false,
      verifiers: ["owner_body"],
    },
    {
      key: "swim.pool_incidents",
      source: "system",
      renewal: "continuous",
      gate: false,
      verifiers: ["system"],
    },
  ] satisfies readonly {
    key: string;
    source: StandardSource | "owner_record";
    renewal: StandardRenewal;
    gate: boolean;
    verifiers: readonly StandardVerifier[];
  }[],
};

// ---------------------------------------------------------------------------------------------
// The rulebook (board CcRulebook)
// ---------------------------------------------------------------------------------------------

export const RULE_KEYS = ["r01", "r07", "r12", "r14", "r18", "r21", "r25"] as const;
export type RuleKey = (typeof RULE_KEYS)[number];

export interface RuleSeed {
  id: string;
  standards: number;
  since: string;
  version: number;
  /** Who it applies to: every academy, the licensed ones, or a count per office. */
  reach: "all" | "licensed" | PerOffice;
  scope: TextRef;
  status: "in_force" | "upcoming";
  applies: readonly TextRef[];
  split?: TextRef;
  /** Newest first, the current one included. */
  versions: readonly { version: number; title: string; from: string; to?: string }[];
}

const ALL_REGIONS: TextRef = { key: "all_regions" };

export const RULES: Record<RuleKey, RuleSeed> = {
  r01: {
    id: "R-01",
    standards: 4,
    since: "2026-09-01",
    version: 3,
    reach: "licensed",
    scope: { key: "all_licensed" },
    status: "in_force",
    applies: [{ key: "every_sport" }, ALL_REGIONS],
    versions: [
      { version: 3, title: "r01_v3", from: "2026-09-01" },
      { version: 2, title: "r01_v2", from: "2025-01-01", to: "2026-08-31" },
      { version: 1, title: "first_version", from: "2024-01-01", to: "2024-12-31" },
    ],
  },
  r07: {
    id: "R-07",
    standards: 3,
    since: "2026-09-01",
    version: 2,
    reach: "all",
    scope: { key: "all_academies" },
    status: "in_force",
    applies: [{ key: "every_sport" }, ALL_REGIONS],
    versions: [
      { version: 2, title: "r07_v2", from: "2026-09-01" },
      { version: 1, title: "first_version", from: "2025-01-01", to: "2026-08-31" },
    ],
  },
  r12: {
    id: "R-12",
    standards: 2,
    since: "2026-09-01",
    version: 3,
    reach: "licensed",
    scope: { key: "all_licensed" },
    status: "in_force",
    applies: [{ key: "every_sport" }, ALL_REGIONS, { key: "ages", params: { from: 4, to: 17 } }],
    versions: [
      { version: 3, title: "r12_v3", from: "2026-09-01" },
      { version: 2, title: "r12_v2", from: "2025-01-01", to: "2026-08-31" },
      { version: 1, title: "first_version", from: "2024-01-01", to: "2024-12-31" },
    ],
  },
  r14: {
    id: "R-14",
    standards: 5,
    since: "2026-09-01",
    version: 2,
    reach: { a: 12, b: 17, c: 12 },
    scope: { key: "with_pool" },
    status: "in_force",
    applies: [
      { key: "one_sport", params: { sport: "swimming" } },
      { key: "with_pool" },
      ALL_REGIONS,
      { key: "ages", params: { from: 4, to: 17 } },
    ],
    split: { key: "licensed_provisional", params: { licensed: 39, provisional: 2 } },
    versions: [
      { version: 2, title: "r14_v2", from: "2026-09-01" },
      { version: 1, title: "first_version", from: "2025-01-01", to: "2026-08-31" },
    ],
  },
  r18: {
    id: "R-18",
    standards: 1,
    since: "2025-01-01",
    version: 1,
    reach: "licensed",
    scope: { key: "all_licensed" },
    status: "in_force",
    applies: [{ key: "every_sport" }, ALL_REGIONS],
    versions: [{ version: 1, title: "first_version", from: "2025-01-01" }],
  },
  r21: {
    id: "R-21",
    standards: 2,
    since: "2025-01-01",
    version: 1,
    reach: { a: 7, b: 9, c: 7 },
    scope: { key: "one_sport", params: { sport: "karate" } },
    status: "in_force",
    applies: [{ key: "one_sport", params: { sport: "karate" } }, ALL_REGIONS],
    versions: [{ version: 1, title: "first_version", from: "2025-01-01" }],
  },
  r25: {
    id: "R-25",
    standards: 2,
    since: "2027-03-01",
    version: 1,
    reach: { a: 44, b: 58, c: 50 },
    scope: { key: "outdoor" },
    status: "upcoming",
    applies: [{ key: "outdoor" }, ALL_REGIONS],
    versions: [{ version: 1, title: "first_version", from: "2027-03-01" }],
  },
};

/** The draft of the ratios rule (board CcRulebook, second frame). */
export const RULE_DRAFT = {
  rule: "r12" as RuleKey,
  version: 4,
  against: 3,
  title: "r12_v4",
  draftedOn: "2026-11-12",
  draftedBy: "analyst" as OfficialKey,
  reviewedOn: "2026-11-13",
  reviewedBy: "licensing" as OfficialKey,
  approver: "chair" as OfficialKey,
  appliesFrom: "2027-02-01",
  noticeDays: 30,
  /** The age band's edge, and the athletes for each adult before and after the change. */
  under8: { age: 8, before: 8, after: 6 },
  wouldFall: { a: 21, b: 26, c: 17 } satisfies PerOffice,
  sessions: { a: 212, b: 301, c: 188 } satisfies PerOffice,
  ofSessions: { a: 3940, b: 5610, c: 3020 } satisfies PerOffice,
};

/** Drafts in review beside the one shown (the board counts two). */
export const OTHER_DRAFTS_IN_REVIEW = 1;

// ---------------------------------------------------------------------------------------------
// What the demo keeps (FixtureState)
// ---------------------------------------------------------------------------------------------

/** A change of one standard saved into the draft: by whom (an official's id) and when. */
export interface StoredStandardChange {
  gate: boolean;
  grace: "keep" | "none";
  why: string;
  by: string;
  at: string;
}

export interface StoredPackPublication {
  status: "awaiting_approval" | "published";
  takesEffect: string;
  graceDays: number;
  noticeOn: string;
  askedBy: string;
  askedAt: string;
  approvedBy?: string;
  approvedAt?: string;
}
